import type {Metadata} from 'next';
import { Toaster } from "@/components/ui/toaster";
import { FirebaseClientProvider } from '@/firebase';
import './globals.css';
import './print.css';

export const metadata: Metadata = {
  title: 'Thaj Bakers & Chinese Restaurant',
  description: 'A simple sales receipt generator app for Thaj Bakers & Chinese Restaurant.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;700&display=swap" rel="stylesheet" />
        <link href="https://fonts.googleapis.com/css2?family=PT+Sans:wght@400;700&display=swap" rel="stylesheet" />
        <style dangerouslySetInnerHTML={{ __html: `
          @media print {
            body > iframe {
              display: none !important;
            }
            body > #__next-prerender-indicator {
              display: none !important;
            }
            body > .Toastify, body > [data-react-toast] {
              display: none !important;
            }
            body > [data-radix-toast-viewport] {
              display: none !important;
            }
          }
        `}} />
      </head>
      <body className="font-body antialiased">
        <FirebaseClientProvider>
          {children}
        </FirebaseClientProvider>
        <Toaster />
      </body>
    </html>
  );
}
