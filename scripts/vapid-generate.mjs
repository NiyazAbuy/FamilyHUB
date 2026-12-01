// Prints a new VAPID key pair for Web Push. Copy the lines into .env.local
// (or the server's environment). Keep VAPID_PRIVATE_KEY secret.
import webpush from "web-push";

const keys = webpush.generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
console.log("VAPID_SUBJECT=mailto:you@example.com");
