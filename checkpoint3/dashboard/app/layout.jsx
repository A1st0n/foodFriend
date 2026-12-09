import './globals.css';
import { Instrument_Serif } from 'next/font/google';

// Same display serif as the Patronage template.
const serif = Instrument_Serif({ subsets: ['latin'], weight: '400', variable: '--font-serif', display: 'swap' });

export const metadata = { title: 'FoodFriend', description: 'FoodFriend database dashboard, CSE 111 Checkpoint 3' };

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={serif.variable}>
      <body>
        <a className="skip" href="#main">Skip to content</a>
        <nav className="nav">
          <span className="brand">FoodFriend</span>
          <span className="muted small">CSE 111 · Checkpoint 3 · Alston Bravo &amp; Eduardo Sanchez</span>
        </nav>
        <main id="main">{children}</main>
        <footer className="foot muted small">
          SQLite3 · Next.js / React · every input bound with ? placeholders
        </footer>
      </body>
    </html>
  );
}
