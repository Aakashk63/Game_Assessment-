# EduGames Arena

An independent, responsive educational games arena featuring **Tug of War** (local & vs Computer AI), **Online Tug** (room-code multiplayer), **Memory Arena**, and **Color Burst**.

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons
- **Audio:** Web Audio API synthesizer (`src/services/audioService.ts`)
- **Multiplayer / Persistence:** Optional Supabase (`@supabase/supabase-js`) with automatic local `BroadcastChannel` + `localStorage` fallback

## Setup Instructions

1. Install dependencies:
   ```bash
   npm install
   ```
2. (Optional) Copy `.env.example` to `.env` and add your Supabase project URL and anon key, then apply `supabase/migrations/001_initial_schema.sql`.
3. Start the development server:
   ```bash
   npm run dev
   ```
4. Build for production:
   ```bash
   npm run build
   ```
5. Run game engine unit tests:
   ```bash
   npm test
   ```

