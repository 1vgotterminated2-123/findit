# FindIt — Firebase Spark starter (v0.2.1)

This version is configured for Firebase project `findit-8c018` and designed for a no-billing Firebase Spark project and GitHub Pages.

## Included
- Responsive school lost-and-found website
- Firebase email/password and optional Google authentication
- School directory and school registration requests
- Lost and found report submission (no photos)
- Found listings and ownership claims
- Firestore Security Rules for school-level access boundaries
- Access-code proof using SHA-256 hashes checked by Firestore Security Rules

## Free-plan architecture
- GitHub Pages: static frontend hosting
- Firebase Authentication: accounts
- Cloud Firestore: schools, settings, reports, claims, access-code hashes, and grants
- No Firebase Storage
- No Firebase Cloud Functions
- No service-account key in the repository

## Public Firebase configuration
`public/firebase-config.js` is public by design. It identifies the Firebase project, but it is not an admin credential. Security depends on Firestore Rules and Authentication. Never publish a service-account JSON file, private key, or admin SDK credential.

## Firebase setup
1. Create/select a Firebase project and register a Web App.
2. Enable Authentication → Email/Password; Google is optional.
3. Create Cloud Firestore in Production mode.
4. The supplied `public/firebase-config.js` is already configured for Firebase project `findit-8c018`. Keep it in the `public` folder when deploying.
5. Deploy rules with Firebase CLI:

```bash
npm install -g firebase-tools
firebase login
firebase use --add
firebase deploy --only firestore:rules
```

Stay on Spark. Do not enable Storage or Cloud Functions for this version.

## GitHub Pages
Publish the `public` folder using GitHub Pages. Add your GitHub Pages hostname under Firebase Authentication → Settings → Authorized domains.

## Platform administrator bootstrap
After creating your own account, copy your Firebase Authentication UID. In Firestore Console create a top-level `platformAdmins` collection and a document whose ID is exactly your UID. Add `role` (string) = `platformAdmin`.

The starter's school registration requests are stored in `schoolRequests`. The initial project still requires the platform administrator approval workflow UI to be completed; do not make a school active by editing arbitrary student data. The admin dashboard is a placeholder in this version.

## Access-code security model
The original access code is not stored in Firestore. A school administrator generates a high-entropy code and stores only its SHA-256 hash as the document ID in `schools/{schoolId}/validAccessCodes/{hash}`. Clients cannot read or enumerate this collection. When a user enters a code, the browser hashes it and attempts to create their own `accessGrants/{uid}` document. Firestore Security Rules only permit the grant if that hash document exists. Grants expire after 12 hours.

Important limitations:
- This starter currently includes the student-side verification mechanism, but the school administrator UI for generating/revoking hashes still needs to be completed.
- Codes must be generated randomly and be long (at least 20 random characters). Do not use short words, school names, or predictable phrases.
- Existing grants last until their 12-hour expiry even if the code hash is removed, unless an administrator deletes those grants.
- Firestore Rules cannot provide sophisticated per-IP rate limiting. High-entropy codes, Firebase App Check, and monitoring are important.

## Security and production caveats
These rules are a starting point and must be tested with the Firebase Emulator Suite / Rules Playground before real student data is used. The starter is not yet a production-approved student records system. Do not collect sensitive personal information. Before any real school adoption, obtain school approval, review privacy obligations, test student/owner/admin/platform-admin access separately, add App Check and enforce it only after testing, and establish retention/deletion procedures.
