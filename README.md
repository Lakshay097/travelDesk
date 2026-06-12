# Request Tracker — Vercel Deployment Guide

## Project Structure

```
request-tracker/
├── api/
│   └── lookup.js      ← Serverless function (holds your API key securely)
├── index.html         ← Frontend (no API keys here)
├── vercel.json        ← Vercel routing config
├── package.json       ← Project metadata
└── README.md
```

---

## Step-by-Step Deployment

### Step 1 — Install Vercel CLI

Open your terminal and run:

```bash
npm install -g vercel
```

### Step 2 — Create a free Vercel account

Go to https://vercel.com and sign up (GitHub login recommended).

### Step 3 — Put your files in a folder

Create a folder called `request-tracker` and place these files inside it exactly as structured above.

### Step 4 — Deploy from terminal

```bash
cd request-tracker
vercel
```

- It will ask: **"Set up and deploy?"** → Press **Y**
- **"Which scope?"** → Select your account
- **"Link to existing project?"** → **N**
- **"Project name?"** → Type `request-tracker` (or anything you like)
- **"In which directory is your code?"** → Press Enter (current directory)
- **"Want to override settings?"** → **N**

Vercel will deploy and give you a preview URL like `https://request-tracker-xyz.vercel.app`

### Step 5 — Set Environment Variables (CRITICAL)

This is where your JotForm API key lives — **never** in the frontend code.

**Option A: Via Vercel Dashboard (easier)**

1. Go to https://vercel.com/dashboard
2. Click your `request-tracker` project
3. Click **Settings** → **Environment Variables**
4. Add these two variables:

   | Name | Value |
   |------|-------|
   | `JOTFORM_API_KEY` | `your_actual_jotform_api_key` |
   | `JOTFORM_FORM_ID` | `your_form_id_number` |

5. Make sure **Production**, **Preview**, and **Development** are all checked
6. Click **Save**

**Option B: Via CLI**

```bash
vercel env add JOTFORM_API_KEY
# Paste your API key when prompted

vercel env add JOTFORM_FORM_ID
# Paste your Form ID when prompted
```

### Step 6 — Redeploy to apply env vars

After setting environment variables, redeploy:

```bash
vercel --prod
```

Your live URL will be: `https://request-tracker-[your-name].vercel.app`

---

## Step 7 — Configure the App UI

Open your deployed app → click **Configure** (top right) and fill in:

| Setting | What to enter |
|---------|--------------|
| **Search Field Name** | The exact JotForm field label users search by, e.g. `request_id` or `IRF ID`. Leave blank to match any field. |
| **App Title** | e.g. `Travel Desk Tracker` |
| **Search Placeholder** | e.g. `IRF-ABC12` — shown as the example in search box |
| **Approval Stage Fields** | Comma-separated JotForm field labels in approval order, e.g. `hr_status, hod_status, admin_status` |
| **Fields to Hide** | Fields you don't want displayed, e.g. `internal_notes` |

These settings are saved in the browser (localStorage) — no server needed.

---

## Finding Your JotForm API Key & Form ID

**API Key:**
1. Log in to JotForm
2. Go to Settings (top right) → API
3. Copy your API Key

**Form ID:**
- Open your form in JotForm
- The URL will look like: `https://www.jotform.com/build/123456789`
- `123456789` is your Form ID

---

## Local Development

To run locally (useful for testing):

```bash
npm install
vercel dev
```

This starts a local server at `http://localhost:3000` with the serverless functions working.

---

## How It Works

```
Browser                    Vercel Server              JotForm API
   │                            │                          │
   │  GET /api/lookup?id=XYZ    │                          │
   │ ─────────────────────────► │                          │
   │                            │  GET /form/ID/submissions│
   │                            │  (with secret API key)   │
   │                            │ ────────────────────────►│
   │                            │ ◄────────────────────────│
   │                            │  Find matching row        │
   │  { id, answers, status }   │  Return only that row    │
   │ ◄─────────────────────── │                          │
```

**Why this is secure:**
- API key is in Vercel environment variables, never sent to the browser
- Users only see their own matching submission, not all 1000
- The backend validates all inputs before calling JotForm

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| "Server not configured" error | Set env vars in Vercel dashboard and redeploy |
| "No request found" for a valid ID | Check that Search Field Name matches your JotForm field label exactly |
| CORS error in browser console | The `/api/lookup.js` already handles CORS — check Vercel deployment went through |
| Approval timeline not showing | Ensure Stage Field names match JotForm field labels exactly (case-insensitive) |
| 502 error | Double-check your JOTFORM_API_KEY and JOTFORM_FORM_ID are correct |