# JARVIS — Voice-First Gemini Assistant with Native Windows OS Control

JARVIS is a voice-only personal AI assistant featuring a glowing blue 3D C60 Buckminsterfullerene orb, Gemini Live British voice conversation, procedural background music, 1280×720 thumbnail generation, screen/camera vision, and **built-in native Windows OS control** in pure TypeScript.

## Run in VS Code on Windows (Native Desktop Mode)

When run locally on Windows, `server/windowsOs.ts` automatically executes Windows OS commands directly in Node.js/TypeScript—no separate Python bridge script is required.

1. Open this folder in **VS Code**.
2. Create a `.env` file in the root folder and add your Gemini API key:
   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   ```
3. Open the VS Code terminal (`Ctrl + \``) and run:
   ```bash
   npm install
   npm run dev
   ```
4. Open **http://localhost:3000** in Chrome or Edge and allow microphone access. The top bar will automatically show **Windows OS · Active**.

### Supported Voice Commands on Windows
- *"What app am I using?"* / *"Track my open windows"*
- *"Open VS Code"*, *"Open Chrome"*, *"Open YouTube"*, *"Search YouTube for..."*
- *"Scroll down"*, *"Scroll up"*, *"Click"*, *"Press Alt+Tab"*, *"Type..."*
- *"Message Alex on WhatsApp saying I'll be there in 10 minutes"*
- *"Call Mom on WhatsApp"* (opens WhatsApp and selects the contact ready for you to start the call)
- *"Draft an email to..."* (copies draft & opens your mail app)
- *"Turn the volume up"*, *"Mute audio"*, *"Next track"*
- *"Lock my PC"*, *"Shut down my computer"* / *"Cancel shutdown"*
- *"Play cinematic music"* / *"Make me a YouTube thumbnail for..."*
