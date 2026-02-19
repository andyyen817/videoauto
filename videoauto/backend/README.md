# Backend Files - Essential Only

This directory contains **only the backend files that the frontend actually uses**. All deprecated and unused code has been excluded.

## Quick Start

```bash
cd backend
npm install
node server.js
```

The server will start on port 8765 (http://localhost:8765).

## What's Included

This backend includes only the files necessary to support the frontend's API calls:

### Core Server Files
- `server.js` - Main HTTP server with all API endpoints
- `server-fixes.js` - Fixed implementations for material library and video generation
- `package.json` - Node.js dependencies
- `env.yaml` - Configuration file (Gemini API keys, etc.)

### TTS Services
- `edge-tts.js` - Edge TTS service
- `edge-tts-enhanced.js` - Enhanced Edge TTS with EasyVoice improvements
- `system-tts.js` - System TTS fallback
- `paddlespeech-tts.js` - PaddleSpeech TTS (high-quality Chinese)

### XHS (Xiaohongshu) Services
- `xhs-qr-service.js` - QR code login service for XHS main site
- `xhs-crawler/` - XHS video crawler and downloader
- `xhs-toolkit-main/` - XHS Creator Center toolkit (Python-based)
- `GetCreator/` - XHS search and resource collection

### Utilities
- `utils/` - Shared utilities (text-splitter, etc.)

## What's Excluded

The following directories/files are **NOT included** because the frontend doesn't use them:

### ❌ AutoSubmit/
**Reason**: Deprecated. The frontend uses `/api/xhs-toolkit/*` endpoints instead of `/api/xhs-publish/*`.

The AutoSubmit module was replaced by xhs-toolkit-main for better reliability and anti-detection.

### ❌ ai_service/
**Reason**: Not used by frontend. No API endpoints call this service.

### ❌ hot_content_mixer/
**Reason**: Not used by frontend. No API endpoints call this service.

### ❌ Frontend files (index.html, css/, js/, etc.)
**Reason**: These are in the separate `frontend/` directory.

### ❌ Test and documentation files
**Reason**: Not needed for runtime.

## API Endpoints Supported

The backend supports these API endpoints that the frontend actually uses:

### Project Management
- `GET /api/projects/list` - List all projects
- `POST /api/projects/create` - Create new project
- `POST /api/projects/update-settings` - Update project settings
- `DELETE /api/projects/delete` - Delete project

### Material Library
- `GET /api/library/segments` - Get video segments for a project
- `DELETE /api/library/segments/:id` - Delete a segment
- `GET /api/library/segment-file` - Stream video file
- `GET /api/library/thumbnail` - Get thumbnail image

### XHS Login (Main Site)
- `POST /api/xhs/check-login-status` - Check if logged into XHS main site
- `POST /api/xhs/get-qr-code` - Get QR code for XHS main site login

### XHS Login (Creator Center)
- `POST /api/xhs-toolkit/check-login` - Check if logged into Creator Center
- `POST /api/xhs-toolkit/get-qr-code` - Get QR code for Creator Center login

### Auto Workflow
- `POST /api/auto-workflow/full-process` - Execute full video creation and publishing workflow (SSE streaming)

## Dependencies

Install dependencies with:

```bash
npm install
```

Key dependencies:
- `playwright` - Browser automation for XHS
- `js-yaml` - Configuration file parsing
- `edge-tts` - Text-to-speech
- `iconv-lite` - Character encoding
- `ws` - WebSocket support

## Configuration

Edit `env.yaml` to configure:

```yaml
Gemini-API-KEY: "your-api-key-here"
Gemini-BASE-URL: "https://generativelanguage.googleapis.com"
Gemini-MODEL: "gemini-1.5-flash"
```

## File Structure

```
backend/
├── server.js                 # Main server
├── server-fixes.js           # Fixed implementations
├── package.json              # Dependencies
├── env.yaml                  # Configuration
├── edge-tts.js              # TTS services
├── edge-tts-enhanced.js
├── system-tts.js
├── paddlespeech-tts.js
├── xhs-qr-service.js        # XHS QR login
├── utils/                    # Utilities
│   └── text-splitter.js
├── xhs-crawler/             # XHS crawler
│   ├── xhs-service.js
│   └── xhs-task-manager.js
├── xhs-toolkit-main/        # Creator Center toolkit
│   └── src/
│       └── auth/
│           └── smart_auth_server.py
└── GetCreator/              # XHS search & resources
    └── RedBook/
        └── get_creator_id.js
```

## Notes

- Port 8765 is fixed and cannot be changed
- The server uses HTTP (not HTTPS) for local development
- XHS login requires Playwright browsers: `npm run install-playwright`
- Some features require Python 3.x for xhs-toolkit-main

## Troubleshooting

### Server won't start
- Check if port 8765 is already in use
- Verify `env.yaml` exists and is valid YAML

### XHS login fails
- Install Playwright browsers: `npx playwright install chromium`
- Check if xhs-toolkit-main Python dependencies are installed

### TTS not working
- Check if PaddleSpeech is installed (optional, falls back to Edge TTS)
- Verify internet connection for Edge TTS

## See Also

- `BACKEND_FILES_MANIFEST.md` - Detailed file inventory
- `EXCLUDED_FILES.md` - List of excluded files and reasons
