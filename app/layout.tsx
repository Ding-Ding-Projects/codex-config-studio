import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://ding-ding-projects.github.io/codex-config-studio/'),
  title: 'Codex Config Studio',
  description: 'A complete, typed, local-first graphical editor for Codex configuration.',
  openGraph: {
    title: 'Codex Config Studio',
    description: 'A complete, typed, local-first graphical editor for Codex configuration.',
    url: 'https://ding-ding-projects.github.io/codex-config-studio/',
    type: 'website',
    siteName: 'Codex Config Studio',
    images: [{
      url: 'https://ding-ding-projects.github.io/codex-config-studio/social-preview.png',
      width: 1280,
      height: 640,
      alt: 'Codex Config Studio violet configuration workbench',
    }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Codex Config Studio',
    description: 'A complete, typed, local-first graphical editor for Codex configuration.',
    images: ['https://ding-ding-projects.github.io/codex-config-studio/social-preview.png'],
  },
  other: { 'theme-color': '#5f42a5' },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
