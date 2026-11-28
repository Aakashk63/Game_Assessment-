/**
 * Verified Spline Community exploration catalog & optional exported runtime config.
 *
 * Per Spline technical integration rules:
 * - Community share URLs are NOT direct production `.splinecode` runtime URLs.
 * - Each Community scene requires opening in Spline, logging in, Remixing, configuring
 *   events/animations, and exporting a `.splinecode` URL from the Spline editor.
 * - Optional exported URLs can be supplied via VITE_SPLINE_CHARACTER_URL and
 *   VITE_SPLINE_WORLD_URL without hardcoding unverified endpoints.
 */
export interface SplineCommunityReference {
  title: string;
  creator: string;
  communityUrl: string;
  category: 'character' | 'companion' | 'environment';
  requiresRemixAndExport: boolean;
}

export const SPLINE_COMMUNITY_REFERENCES: SplineCommunityReference[] = [
  {
    title: 'NEXBOT - robot character concept',
    creator: 'aximoris',
    communityUrl: 'https://app.spline.design/community/file/615b9422-9985-43f6-8593-d7d7bc3b0be1',
    category: 'character',
    requiresRemixAndExport: true,
  },
  {
    title: 'R4X Bot',
    creator: 'vladkolokolnikov',
    communityUrl: 'https://community.spline.design/file/a38eafa0-2fa5-4630-983f-6940475adf5e',
    category: 'companion',
    requiresRemixAndExport: true,
  },
  {
    title: 'GENKUB - Greeting robot',
    creator: 'kubrakgv',
    communityUrl: 'https://app.spline.design/community/file/8cfb6748-f3dd-44dd-89fb-f46c7ab4186e',
    category: 'character',
    requiresRemixAndExport: true,
  },
  {
    title: 'Robot follow cursor for landing page',
    creator: 'victorgg',
    communityUrl: 'https://app.spline.design/community/file/401875e7-6d8e-4027-9632-7a243433f3a1',
    category: 'companion',
    requiresRemixAndExport: true,
  },
];

export const SPLINE_RUNTIME_CONFIG = {
  characterSceneUrl: (import.meta.env?.VITE_SPLINE_CHARACTER_URL as string | undefined) || '',
  worldSceneUrl: (import.meta.env?.VITE_SPLINE_WORLD_URL as string | undefined) || '',
  birdSceneUrl: (import.meta.env?.VITE_SPLINE_BIRD_URL as string | undefined) || '',
};

