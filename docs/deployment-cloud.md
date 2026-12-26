# Cloud Deployment Guide — Virtual Aroona (Frontend + Backend + Voice Service)

A step-by-step walkthrough for deploying this monorepo to cloud platforms:
- `frontend/` (Next.js) → Vercel
- `backend/` (NestJS) → Render
- `voice-service/` (Pipecat/FastAPI) → Render
- Database → Aiven (already set up)

No credit card needed anywhere in this flow.

---

## 0. Before you start

Make sure your repo is pushed to GitHub (or GitLab/Bitbucket) — all three platforms deploy by connecting to your git repo, not by uploading files manually. If it's not on GitHub yet:

```bash
cd your-repo
git init
git add .
git commit -m "initial commit"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

**Also, right now, before deploying anything:** make sure a `.gitignore` at the repo root excludes `.env`, `.env.local`, `node_modules/`, `__pycache__/`, `*.pyc`, and `logs/`. You never want real secrets committed. If you're not sure, run:

```bash
git log --all --full-history -- "*.env"
```

If that returns anything, you've committed a `.env` file before — rotate every secret in it immediately (treat as compromised), then remove it from git history before making the repo public or connecting it to hosting.

---

## 1. Deploy the backend (Render) - DEPLOY FIRST

**Deploy the backend first** since both frontend and voice-service need its URL.

1. Go to render.com → sign up with GitHub (no card required).
2. Click **New → Web Service**, connect your repo.
3. Set:
   - **Root Directory**: `backend`
   - **Runtime**: Node
   - **Build Command**: `npm install && npm run build`
   - **Start Command**: `npm run start:prod`
   - **Instance Type**: Free
4. Add **Environment Variables** (Render → your service → Environment tab):
   ```
   NODE_ENV=production
   LOG_LEVEL=INFO
   DATABASE_URL=<your Aiven Postgres connection string, with ?sslmode=require>
   OPENROUTER_API_KEY=<your OpenRouter key>
   OPENROUTER_MODEL=deepseek/deepseek-chat
   OPENROUTER_VOICE_MODEL=meta-llama/llama-3.1-8b-instruct:free
   SESSION_SECRET=<generate via: openssl rand -hex 32>
   ADMIN_PASSWORD=<your secure admin password>
   FRONTEND_URL=https://your-frontend-name.vercel.app
   CORS_ORIGINS=https://your-frontend-name.vercel.app,http://localhost:3001
   SESSION_INACTIVITY_THRESHOLD_MINUTES=30
   SESSION_ANALYTICS_INTERVAL_MINUTES=15
   SESSION_ANALYTICS_MAX_CONCURRENT=3
   SESSION_ANALYTICS_RETRY_COUNT=1
   REQUEST_TIMEOUT_MS=30000
   DATABASE_POOL_SIZE=10
   ENABLE_HANDOFF=true
   ENABLE_VOICE_ANALYTICS=true
   ENABLE_RATE_LIMITING=true
   ENABLE_ANALYTICS=true
   ```
   
   **Note**: Set `FRONTEND_URL` to your planned Vercel domain (you'll get this in step 2). If you don't know it yet, use a placeholder and update it after step 2.

5. Click **Create Web Service**. First deploy will take a few minutes. You'll get a URL like `your-backend.onrender.com`.
6. **Test it**: visit `https://your-backend.onrender.com/health` (if you have a health endpoint) or check the logs for "Backend running on" message.

---

## 2. Deploy the frontend (Vercel)

1. Go to vercel.com → sign up with GitHub (no card required for Hobby plan).
2. Click **Add New → Project**, select your repo.
3. Vercel will try to auto-detect Next.js. Before deploying, click **Edit** next to Root Directory and set it to:
   ```
   frontend
   ```
4. Under **Environment Variables**, add:
   ```
   NODE_ENV=production
   NEXT_PUBLIC_API_URL=https://your-backend.onrender.com
   NEXT_PUBLIC_BACKEND_URL=https://your-backend.onrender.com
   NEXT_PUBLIC_VOICE_SERVICE_URL=wss://your-voice-service.onrender.com/ws
   NEXTAUTH_SECRET=<generate via: openssl rand -hex 32>
   NEXTAUTH_URL=https://your-project.vercel.app
   ```
   
   **Note**: For `NEXT_PUBLIC_VOICE_SERVICE_URL`, use your planned voice service URL from step 3. If you don't know it yet, use a placeholder and update it after step 3.

5. Click **Deploy**. You'll get a URL like `your-project.vercel.app`.
6. **Update backend CORS**: Go back to Render → your backend service → Environment → update `FRONTEND_URL` and `CORS_ORIGINS` with your actual Vercel URL, then redeploy the backend.

---

## 3. Deploy the voice service (Render)

1. Same Render account, click **New → Web Service** again, same repo.
2. Set:
   - **Root Directory**: `voice-service`
   - **Runtime**: Python 3
   - **Build Command**: `pip install -r requirements.txt`
   - **Start Command**: `uvicorn server:app --host 0.0.0.0 --port $PORT`
   - **Instance Type**: Free
3. Add **Environment Variables**:
   ```
   DEEPGRAM_API_KEY=<your Deepgram key>
   DEEPGRAM_STT_MODEL=nova-2
   DEEPGRAM_TTS_VOICE=aura-asteria-en
   CHAT_API_URL=https://your-backend.onrender.com/chat
   BACKEND_URL=https://your-backend.onrender.com
   OPENROUTER_API_KEY=<your OpenRouter key - same as backend>
   OPENROUTER_VOICE_MODEL=meta-llama/llama-3.1-8b-instruct:free
   LOG_LEVEL=INFO
   SESSIONS_PER_IP_PER_HOUR=10
   TURNS_PER_IP_PER_DAY=200
   MAX_CONCURRENT_SESSIONS=20
   MAX_SESSION_DURATION_MINUTES=15
   MAX_TURNS_PER_SESSION=50
   RATE_LIMIT_SESSION_TTL_HOURS=1
   RATE_LIMIT_TURN_TTL_HOURS=24
   RATE_LIMIT_IP_SALT=<generate via: openssl rand -hex 32>
   ENABLE_FULL_LOGGING=false
   ENABLE_RATE_LIMITER_STATS=true
   ENABLE_STT_DEBUG_LOGGING=true
   STT_CONFIDENCE_THRESHOLD=0.4
   ENABLE_TRANSCRIPT_CLEANING=true
   ```
4. Click **Create Web Service**. You'll get a URL like `your-voice-service.onrender.com`.
5. **Update frontend**: Go back to Vercel → your project → Settings → Environment Variables → update `NEXT_PUBLIC_VOICE_SERVICE_URL` to `wss://your-voice-service.onrender.com/ws`, then redeploy.

---

## 4. Configure database network access (Aiven)

Log into your Aiven console → your Postgres service → check the **Allowed IP Addresses** / network access settings. For free tier deployment:
- Set it to allow all (`0.0.0.0/0`) — simplest and acceptable for a free personal project, since Aiven still requires SSL + password auth.
- Aiven's free tier doesn't work well with Render's dynamic IPs, so allowlisting specific IPs isn't practical.

---

## 5. Final configuration updates

### Update all URLs with actual deployed URLs:

1. **Backend Environment** (Render → backend service → Environment):
   - `FRONTEND_URL=https://your-actual-project.vercel.app`
   - `CORS_ORIGINS=https://your-actual-project.vercel.app,http://localhost:3001`

2. **Frontend Environment** (Vercel → project → Settings → Environment Variables):
   - `NEXT_PUBLIC_API_URL=https://your-actual-backend.onrender.com`
   - `NEXT_PUBLIC_BACKEND_URL=https://your-actual-backend.onrender.com`  
   - `NEXT_PUBLIC_VOICE_SERVICE_URL=wss://your-actual-voice-service.onrender.com/ws`
   - `NEXTAUTH_URL=https://your-actual-project.vercel.app`

3. **Voice Service Environment** (Render → voice service → Environment):
   - `CHAT_API_URL=https://your-actual-backend.onrender.com/chat`
   - `BACKEND_URL=https://your-actual-backend.onrender.com`

4. **Redeploy everything** after updating URLs:
   - Render services redeploy automatically when you save environment changes
   - Vercel: Go to **Deployments** tab → **⋯** menu on latest → **Redeploy** (required for `NEXT_PUBLIC_*` vars)

---

## 6. End-to-end test

- Visit your Vercel frontend URL.
- Try the text chat — confirm it hits your Render backend and gets a real RAG answer.
- Try the voice widget — confirm it connects to the Render voice service, greeting plays, and a conversation works.
- **Expect a ~30-60s delay the first time** either Render service is hit after being idle — that's the free-tier cold start, not a bug.

---

## 7. Environment variable reference

### Backend (NestJS on Render)
| Variable | Required | Example | Purpose |
|----------|----------|---------|---------|
| `NODE_ENV` | ✅ | `production` | Environment mode |
| `LOG_LEVEL` | ✅ | `INFO` | Logging level |
| `DATABASE_URL` | ✅ | `postgresql://user:pass@host:port/db?sslmode=require` | Aiven Postgres |
| `OPENROUTER_API_KEY` | ✅ | `sk-or-...` | OpenRouter API key |
| `OPENROUTER_MODEL` | ✅ | `deepseek/deepseek-chat` | Chat model |
| `OPENROUTER_VOICE_MODEL` | ✅ | `meta-llama/llama-3.1-8b-instruct:free` | Voice model |
| `SESSION_SECRET` | ✅ | 32+ char random | Session security |
| `ADMIN_PASSWORD` | ✅ | secure password | Admin panel auth |
| `FRONTEND_URL` | ✅ | `https://yourapp.vercel.app` | CORS config |
| `CORS_ORIGINS` | ✅ | `https://yourapp.vercel.app,http://localhost:3001` | CORS origins |

### Frontend (Next.js on Vercel)
| Variable | Required | Example | Purpose |
|----------|----------|---------|---------|
| `NODE_ENV` | ✅ | `production` | Environment mode |
| `NEXT_PUBLIC_API_URL` | ✅ | `https://backend.onrender.com` | Backend API URL |
| `NEXT_PUBLIC_BACKEND_URL` | ✅ | `https://backend.onrender.com` | Backend URL |
| `NEXT_PUBLIC_VOICE_SERVICE_URL` | ✅ | `wss://voice.onrender.com/ws` | Voice WebSocket |
| `NEXTAUTH_SECRET` | ✅ | 32+ char random | NextAuth security |
| `NEXTAUTH_URL` | ✅ | `https://yourapp.vercel.app` | NextAuth base URL |

### Voice Service (FastAPI on Render)
| Variable | Required | Example | Purpose |
|----------|----------|---------|---------|
| `DEEPGRAM_API_KEY` | ✅ | `your-deepgram-key` | Speech processing |
| `DEEPGRAM_STT_MODEL` | ✅ | `nova-2` | Speech-to-text model |
| `DEEPGRAM_TTS_VOICE` | ✅ | `aura-asteria-en` | Text-to-speech voice |
| `CHAT_API_URL` | ✅ | `https://backend.onrender.com/chat` | Backend chat endpoint |
| `BACKEND_URL` | ✅ | `https://backend.onrender.com` | Backend base URL |
| `OPENROUTER_API_KEY` | ✅ | `sk-or-...` | OpenRouter API key |
| `OPENROUTER_VOICE_MODEL` | ✅ | `meta-llama/llama-3.1-8b-instruct:free` | Voice model |
| `RATE_LIMIT_IP_SALT` | ✅ | 32+ char random | Rate limiting privacy |

---

## Updating environment variables later

### Render (backend / voice-service)
1. Render dashboard → select the service → **Environment** tab.
2. Edit the value directly.
3. Click **Save Changes** — Render automatically triggers a redeploy with the new env var.

### Vercel (frontend)  
1. Vercel dashboard → project → **Settings → Environment Variables**.
2. Edit the value.
3. **Important**: Go to **Deployments** → latest → **⋯ → Redeploy** manually (required for `NEXT_PUBLIC_*` vars).

---

## Troubleshooting

### Common Issues

**Backend won't start:**
- Check `SESSION_SECRET` is set (app crashes without it)
- Verify `DATABASE_URL` includes `?sslmode=require`
- Check Render logs for specific error messages

**Frontend can't connect to backend:**
- Verify `CORS_ORIGINS` in backend includes your Vercel URL
- Check `NEXT_PUBLIC_API_URL` points to correct backend URL
- Ensure both services are deployed and running

**Voice service connection fails:**
- Verify `NEXT_PUBLIC_VOICE_SERVICE_URL` uses `wss://` not `https://`
- Check voice service logs for WebSocket errors
- Confirm all rate limiting variables are set

**Cold start delays:**
- First request after 15+ minutes of inactivity takes 30-60s (normal for free tier)
- Consider paid tier for production use to eliminate cold starts

**Database connection errors:**
- Ensure Aiven network access allows `0.0.0.0/0` 
- Verify `DATABASE_URL` format is correct
- Check database credentials haven't expired

### Quick Health Checks

```bash
# Check backend
curl https://your-backend.onrender.com/health

# Check frontend (should return HTML)
curl https://your-project.vercel.app

# Check voice service WebSocket (requires wscat)
npx wscat -c wss://your-voice-service.onrender.com/ws
```

---

## Security Notes

- Never commit real `.env` files with actual secrets
- Use different API keys for development and production  
- Rotate secrets regularly (especially if repo was ever public with secrets)
- Use strong, unique passwords for admin access
- All communication is over HTTPS/WSS in production
- Rate limiting is enabled by default to prevent abuse

---

## Performance Optimization

For production use, consider upgrading from free tiers:
- **Render**: Paid plans eliminate cold starts and provide more CPU/memory
- **Vercel**: Pro plan offers better performance and more build time
- **Aiven**: Paid plans provide dedicated resources and better performance
- **APIs**: OpenRouter and Deepgram paid tiers offer higher rate limits

The free tier setup is perfect for development, demos, and low-traffic personal projects.