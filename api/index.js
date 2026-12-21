// Vercel Function: every /api/* request is rewritten here (see vercel.json) and handled by the Express app.
// The app is compiled to server/dist by `npm run build` before Vercel bundles this function.
export { default } from "../server/dist/app.js";
