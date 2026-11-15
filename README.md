# Headroom Mastering Backend 2

A lightweight backend service for a Headroom Mastering workflow. This project provides a simple API for managing mastering jobs, checking service health, and exposing a browser-based demo UI.

## Features
- Health check endpoint
- Job submission API
- Job status tracking in memory
- Browser UI for demo interactions
- Minimal Node.js + Express setup

## Tech stack
- Node.js
- Express
- HTML/CSS/JavaScript

## Getting started

### 1. Install dependencies
```bash
npm install
```

### 2. Start the server
```bash
npm start
```

The app will run at:
```bash
http://localhost:3000
```

### 3. Optional development mode
```bash
npm run dev
```

## API

### Health
```http
GET /api/health
```

Returns a JSON status payload.

### List jobs
```http
GET /api/jobs
```

### Get one job
```http
GET /api/jobs/:id
```

### Submit a job
```http
POST /api/jobs
Content-Type: application/json
```

Example body:
```json
{
  "title": "Midnight Echo",
  "artist": "The Blue Hour",
  "masteringProfile": "balanced",
  "inputFileName": "mix.wav"
}
```

## Notes
This is a demo backend and not a production-grade mastering engine. It simulates job lifecycle transitions for the UI and acts as a starting point for a real mastering workflow.
