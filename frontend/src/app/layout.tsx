import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'SecureVid — Protected Video Platform',
  description: 'AES-128 encrypted video streaming. Your content, locked down.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
