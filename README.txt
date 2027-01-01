LUXURY WATCHES - setup (Vercel)
1. Upload this whole folder to Vercel (GitHub import or "vercel" command). Framework: Other.
2. In the Vercel project: Storage / Marketplace -> add Upstash Redis and connect it.
3. Settings -> Environment Variables: add ADMIN_PASSWORD (long and unique).
4. Redeploy.
Orders panel: yourdomain/admin.html
Product prices for orders are in api/orders.js. Change them there AND on the website.
