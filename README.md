# Folio

A personal portfolio with a React public site, a private content studio, and an Express/MongoDB API.

## Run locally

1. Install Node.js 18 or newer and MongoDB (local or hosted).
2. Copy `.env.example` to `.env`; set a strong `JWT_SECRET`, a private `ADMIN_EMAIL` and `ADMIN_PASSWORD`, and your MongoDB connection string. The bootstrap admin receives a URL slug based on the email name.
3. Run `npm install`, then `npm run dev`.
4. Open `http://localhost:5173`. Visit `/admin` and sign in with the credentials from `.env`.

The server creates the first admin account on startup if that email does not already exist. Change the example credentials before exposing the app to the internet. The Vite development server proxies `/api` to Express on port 5000. In production, build the frontend with `npm run build` and serve the generated `dist` directory through your preferred static host/reverse proxy. Configure that host to return `index.html` for unknown frontend paths so links such as `/alice` work after a direct visit or page refresh.

## What’s included

The homepage (`/`) shows a complete, clearly labeled example portfolio when the default account has no name or headline yet, or the API cannot be reached. The example includes a portrait, projects, experience, and skills, plus a link to create an account or sign in. This demo is display-only; it is not written into any account. Personal URLs such as `/alice` continue to load only that account's saved content.

- Responsive public portfolio with project filters, profile, experience, skills, and contact links.
- Studio login, profile editor, project/experience/skill CRUD, visibility controls, theme and layout selection, JSON backup/import, and a live portfolio preview.
- JWT-protected account workspaces, bcrypt password hashing, Mongo-backed Mongoose models, request validation, Helmet, and rate limits.
- Four neutral palettes and four layout presets, with no purple or multicolor gradients.

New users can register from `/admin` and request a URL name (slug), then share `https://your-domain.example/their-slug`. Display names can repeat. If the requested URL is taken, signup automatically assigns an available numbered URL such as `/alice-2` or `/alice-3`. The registration response includes the assigned `user.slug`, and the studio shows the actual link in Settings. Existing URLs are preserved; changing a URL in Settings still requires choosing an unused name. Each account owns its own profile, projects, experience, skills, and appearance settings. Existing unowned portfolio records are assigned to the configured bootstrap admin on server startup. Writes require MongoDB and a valid studio login. The contact endpoint validates and acknowledges a message but does not send email; the public site currently provides a mailto fallback.

## API

- `GET /api/v1/health`, `HEAD /api/v1/health` — public health check; returns `200` when MongoDB is connected or `503` otherwise. GET includes a JSON status; HEAD returns headers without a body. No login is required, and responses are not cached.
- `GET /api/v1/portfolio/:slug` — public portfolio payload for a user URL
- `POST /api/v1/auth/register`, `POST /api/v1/auth/login` — create account or obtain a 12-hour JWT
- `/api/v1/profile`, `/projects`, `/experience`, `/skills`, `/config` — authenticated, account-scoped reads and updates
- `PUT /api/v1/auth/slug` — change the signed-in account’s public URL
- `POST /api/v1/contact` — validate a contact request

The admin client sends a full ordered collection on save, so each save replaces that account’s entire list; simultaneous editors for one account can overwrite one another.

For UptimeRobot, create an HTTP(s) monitor pointing to `https://your-backend-domain.example/api/v1/health`, choose the `HEAD` request method, and expect HTTP `200`. Use your deployed backend's domain. You can also use `GET` for the same health check. The check uses the current MongoDB connection state; it does not run a database query.
