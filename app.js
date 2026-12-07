import { firebaseConfig } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  getFirestore, collection, doc, getDoc, getDocs, query, where, orderBy,
  limit, addDoc, setDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const $ = (id) => document.getElementById(id);
const views = ["home","directory","school","register","account","report","admin"];
let currentUser = null;
let currentSchool = null;
let currentSchoolId = null;
let reportType = "lost";
let authMode = "signin";
let schoolCache = [];

function showView(name) {
  views.forEach(v => $(`${v}-view`).classList.toggle("hidden", v !== name));
  window.scrollTo({top:0,behavior:"smooth"});
}
function message(id, text, type="") {
  const el = $(id); el.textContent = text; el.className = `form-message ${type}`;
}
function slugify(s) {
  return s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,55);
}
function escapeHTML(s="") {
  return String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2,"0")).join("");
}
function setSignedInUI(user) {
  currentUser = user;
  $("nav-signin").classList.toggle("hidden",!!user);
  $("nav-signout").classList.toggle("hidden",!user);
  $("account-email").textContent = user ? user.email : "Sign in to manage your reports and claims.";
  $("auth-panel").classList.toggle("hidden",!!user);
  $("signed-in-panel").classList.toggle("hidden",!user);
  if (user) $("signed-in-email").textContent = user.email;
}
onAuthStateChanged(auth, user => setSignedInUI(user));

function readSchoolFromURL() {
  const params = new URLSearchParams(location.search);
  return params.get("school");
}
function setURL(params={}) {
  const url = new URL(location.href);
  url.search = "";
  Object.entries(params).forEach(([k,v]) => url.searchParams.set(k,v));
  history.pushState({}, "", url);
}
async function loadDirectory(search="") {
  $("school-list").innerHTML = '<div class="empty-state">Loading schools…</div>';
  try {
    const snap = await getDocs(query(collection(db,"schools"),where("status","==","active"),limit(100)));
    schoolCache = snap.docs.map(d=>({id:d.id,...d.data()}))
      .filter(s => !search || (s.schoolName||"").toLowerCase().includes(search.toLowerCase()))
      .sort((a,b)=>(a.schoolName||"").localeCompare(b.schoolName||""));
    if (!schoolCache.length) {
      $("school-list").innerHTML = '<div class="empty-state">No active schools found. Try another search, or ask your school to register.</div>';
      return;
    }
    $("school-list").innerHTML = schoolCache.map(s=>`
      <article class="school-card">
        <div class="school-avatar">${escapeHTML((s.schoolName||"S").slice(0,1).toUpperCase())}</div>
        <h3>${escapeHTML(s.schoolName)}</h3>
        <p>${escapeHTML([s.city,s.region].filter(Boolean).join(", "))}</p>
        <button class="button button-secondary" data-school="${escapeHTML(s.slug)}">Open school</button>
      </article>`).join("");
    $("school-list").querySelectorAll("[data-school]").forEach(b=>b.addEventListener("click",()=>openSchoolBySlug(b.dataset.school)));
  } catch (e) {
    $("school-list").innerHTML = `<div class="empty-state">Couldn't load schools. Check your Firebase setup and Firestore rules.<br>${escapeHTML(e.message)}</div>`;
  }
}
async function openSchoolBySlug(slug) {
  showView("school");
  $("school-content").classList.add("hidden");
  $("access-panel").classList.add("hidden");
  $("item-list").innerHTML = '<div class="empty-state">Loading school…</div>';
  try {
    const snap = await getDocs(query(collection(db,"schools"),where("slug","==",slug),where("status","==","active"),limit(1)));
    if (snap.empty) throw new Error("School not found or not active.");
    const d=snap.docs[0]; currentSchoolId=d.id; currentSchool={id:d.id,...d.data()};
    $("school-title").textContent=currentSchool.schoolName;
    $("school-avatar").textContent=(currentSchool.schoolName||"S").slice(0,1).toUpperCase();
    $("school-subtitle").textContent=[currentSchool.city,currentSchool.region].filter(Boolean).join(", ") || "School lost & found";
    setURL({school:slug});
    const cfgSnap=await getDoc(doc(db,"schools",currentSchoolId,"settings","config"));
    const cfg=cfgSnap.exists()?cfgSnap.data():{};
    const mode=cfg.access?.mode||"public";
    let allowed=mode==="public";
    if (mode==="code") {
      if (currentUser) {
        try { const grant=await getDoc(doc(db,"schools",currentSchoolId,"accessGrants",currentUser.uid)); allowed=grant.exists() && grant.data().expiresAt?.toMillis()>Date.now(); } catch {}
      }
      if (!allowed) $("access-panel").classList.remove("hidden");
    } else if (mode==="restricted") {
      if (currentUser) {
        const member=await getDoc(doc(db,"schools",currentSchoolId,"members",currentUser.uid));
        allowed=member.exists();
      }
      if (!allowed) $("access-panel").classList.remove("hidden");
    }
    if (allowed) {
      $("school-content").classList.remove("hidden");
      await loadItems();
    } else {
      $("school-content").classList.add("hidden");
    }
  } catch(e) {
    $("school-title").textContent="School unavailable";
    $("school-subtitle").textContent=e.message;
    $("school-content").classList.add("hidden");
  }
}
async function loadItems() {
  $("item-list").innerHTML='<div class="empty-state">Loading found items…</div>';
  try {
    const snap=await getDocs(query(collection(db,"schools",currentSchoolId,"foundItems"),where("status","==","available"),orderBy("createdAt","desc"),limit(60)));
    renderItems(snap.docs.map(d=>({id:d.id,...d.data()})));
  } catch(e) {
    $("item-list").innerHTML=`<div class="empty-state">No listings available yet, or the database index/rules need setup.<br>${escapeHTML(e.message)}</div>`;
  }
}
let loadedItems=[];
function renderItems(items) {
  loadedItems=items;
  const term=$("item-search").value.toLowerCase();
  const cat=$("category-filter").value;
  const filtered=items.filter(i=>(!cat||i.category===cat)&&(!term||[i.title,i.color,i.brand,i.description,i.location].join(" ").toLowerCase().includes(term)));
  $("listing-count").textContent=`${filtered.length} item${filtered.length===1?"":"s"}`;
  if (!filtered.length) {$("item-list").innerHTML='<div class="empty-state">No matching found items. Try changing your search or filters.</div>';return;}
  $("item-list").innerHTML=filtered.map(i=>`
    <article class="item-card">
      <span class="tag">${escapeHTML(i.category||"Other")}</span>
      <h3 style="margin-top:10px">${escapeHTML(i.title)}</h3>
      <p>${escapeHTML([i.color,i.brand].filter(Boolean).join(" · "))}</p>
      <div class="meta">Found at ${escapeHTML(i.location||"Unspecified")} · ${escapeHTML(i.date||"")}</div>
      <button class="button button-secondary" style="margin-top:13px" data-claim="${escapeHTML(i.id)}">I think this is mine</button>
    </article>`).join("");
  $("item-list").querySelectorAll("[data-claim]").forEach(b=>b.addEventListener("click",()=>submitClaim(b.dataset.claim)));
}
async function submitClaim(itemId) {
  if (!currentUser) {showView("account");message("auth-message","Sign in before submitting a claim.","error");return;}
  const answer=prompt("Describe a distinctive detail that is not shown in the public listing. School staff will use it to verify ownership.");
  if (!answer || answer.trim().length<3) return;
  try {
    await addDoc(collection(db,"schools",currentSchoolId,"claims"),{
      itemId, claimantId:currentUser.uid, verificationAnswer:answer.trim().slice(0,500),
      status:"pending",createdAt:serverTimestamp()
    });
    alert("Claim submitted. School staff will review it. Please wait for instructions before collecting the item.");
  } catch(e) { alert("Couldn't submit claim: "+e.message); }
}
$("access-form").addEventListener("submit",async e=>{
  e.preventDefault();
  if (!currentUser) {message("access-message","Sign in first, then enter the school's access code.","error");showView("account");return;}
  message("access-message","Checking code…");
  try {
    const hash = await sha256Hex($("access-code").value.trim());
    await setDoc(doc(db,"schools",currentSchoolId,"accessGrants",currentUser.uid), {
      codeHash: hash,
      expiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000),
      createdAt: serverTimestamp()
    });
    message("access-message","Access granted for 12 hours.","success");
    await openSchoolBySlug(currentSchool.slug);
  } catch(err) {
    message("access-message","Access denied. The code may be incorrect, expired, or unavailable.","error");
  }
});
function openReport(type) {
  if (!currentUser) {showView("account");message("auth-message","Please sign in before submitting a report.","error");return;}
  reportType=type;
  $("report-eyebrow").textContent=type==="lost"?"LOST ITEM REPORT":"FOUND ITEM REPORT";
  $("report-title").textContent=type==="lost"?"Report a lost item":"Report a found item";
  $("report-description").textContent=type==="lost"?"Tell us what you lost and where you last remember seeing it.":"Describe the item and where you found it. Follow your school's drop-off instructions.";
  $("report-notice").textContent=type==="found"?"Do not keep or arrange a private handoff for found belongings. Follow your school's listed drop-off process.":"Do not include phone numbers, home addresses, or sensitive personal information.";
  showView("report");
}
$("item-report-form").addEventListener("submit",async e=>{
  e.preventDefault();
  if (!currentUser||!currentSchoolId) return;
  const form=new FormData(e.currentTarget), data=Object.fromEntries(form.entries());
  message("report-message","Submitting report…");
  try {
    const target=reportType==="lost"?"lostReports":"foundItems";
    const status=reportType==="lost"?"open":"pending_dropoff";
    await addDoc(collection(db,"schools",currentSchoolId,target),{
      title:String(data.title).trim().slice(0,70),category:data.category,color:String(data.color).trim().slice(0,35),
      brand:String(data.brand||"").trim().slice(0,50),location:data.location,date:data.date,
      description:String(data.description||"").trim().slice(0,500),
      ownerId:currentUser.uid, status, createdAt:serverTimestamp()
    });
    message("report-message",reportType==="found"?"Report submitted. Staff will review it after physical drop-off.":"Lost-item report submitted successfully.","success");
    e.currentTarget.reset();
    setTimeout(()=>{showView("school");loadItems();},1700);
  } catch(err) {message("report-message",err.message||"Submission failed.","error");}
});

$("school-register-form").addEventListener("submit",async e=>{
  e.preventDefault();
  if (!currentUser) {showView("account");message("auth-message","Sign in before registering a school.","error");return;}
  const data=Object.fromEntries(new FormData(e.currentTarget).entries());
  message("register-message","Submitting school application…");
  try {
    const slug=slugify(data.schoolName);
    const duplicate=await getDocs(query(collection(db,"schools"),where("slug","==",slug),limit(1)));
    if(!duplicate.empty) throw new Error("A school with a similar URL already exists.");
    await addDoc(collection(db,"schoolRequests"),{
      schoolName:String(data.schoolName).trim().slice(0,90), slug,
      schoolType:String(data.schoolType).slice(0,40), city:String(data.city).trim().slice(0,70),
      region:String(data.region).trim().slice(0,50), website:String(data.website||"").trim().slice(0,180),
      contactName:String(data.contactName).trim().slice(0,80), contactEmail:String(data.contactEmail).trim().slice(0,120),
      requesterId:currentUser.uid, status:"pending", createdAt:serverTimestamp()
    });
    message("register-message","Application submitted. A platform administrator must approve it.","success");
    e.currentTarget.reset();
  } catch(err) {message("register-message",err.message||"Couldn't submit application.","error");}
});

$("auth-form").addEventListener("submit",async e=>{
  e.preventDefault(); message("auth-message","Please wait…");
  try {
    const email=$("auth-email").value,password=$("auth-password").value;
    if(authMode==="signup") await createUserWithEmailAndPassword(auth,email,password);
    else await signInWithEmailAndPassword(auth,email,password);
    message("auth-message","Signed in successfully.","success");showView("home");
  } catch(err){message("auth-message",err.message,"error");}
});
$("google-signin").addEventListener("click",async()=>{
  try{await signInWithPopup(auth,new GoogleAuthProvider());showView("home");}
  catch(e){message("auth-message",e.message,"error");}
});
document.querySelectorAll("[data-auth-tab]").forEach(b=>b.addEventListener("click",()=>{
  authMode=b.dataset.authTab;
  document.querySelectorAll("[data-auth-tab]").forEach(x=>x.classList.toggle("active",x===b));
  $("auth-submit").textContent=authMode==="signup"?"Create account":"Sign in";
}));
async function doSignout(){await signOut(auth);showView("home");}
$("nav-signout").addEventListener("click",doSignout);$("account-signout").addEventListener("click",doSignout);
$("nav-signin").addEventListener("click",()=>showView("account"));
$("nav-dashboard").addEventListener("click",()=>showView("account"));
$("nav-directory").addEventListener("click",()=>{showView("directory");loadDirectory();});
$("hero-directory").addEventListener("click",()=>{showView("directory");loadDirectory();});
$("hero-register").addEventListener("click",()=>showView("register"));
$("callout-register").addEventListener("click",()=>showView("register"));
$("back-directory").addEventListener("click",()=>{showView("directory");loadDirectory();});
$("search-schools").addEventListener("click",()=>loadDirectory($("school-search").value));
$("school-search").addEventListener("keydown",e=>{if(e.key==="Enter")loadDirectory(e.target.value);});
$("report-lost").addEventListener("click",()=>openReport("lost"));
$("report-found").addEventListener("click",()=>openReport("found"));
$("cancel-report").addEventListener("click",()=>showView("school"));
$("item-search").addEventListener("input",()=>renderItems(loadedItems));
$("category-filter").addEventListener("change",()=>renderItems(loadedItems));
$("dialog-signin").addEventListener("click",()=>{$("signin-dialog").close();showView("account");});

$("footer-status").textContent="Firebase starter";
const initialSlug=readSchoolFromURL();
if(initialSlug) openSchoolBySlug(initialSlug); else showView("home");
