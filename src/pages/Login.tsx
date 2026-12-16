import React from 'react';
import { Auth } from '@supabase/auth-ui-react';
import { ThemeSupa } from '@supabase/auth-ui-shared';
import { supabase } from '../integrations/supabase/client';

export const Login: React.FC = () => {
  const themeMode = typeof document !== 'undefined' && document.documentElement.classList.contains('dark') ? 'dark' : 'light';

  // Application brand colors based on #b5d4b0 Sage Green
  const BRAND = {
    50: '#f7faf6',
    100: '#edf3ec',
    300: '#b5d4b0',
    500: '#8ca988',
    600: '#6fb46f',
    700: '#4a5d48',
    ACCENT: '#6fb46f'
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4">
      <div className="w-full max-w-md bg-white dark:bg-slate-800 p-8 rounded-2xl shadow-2xl border border-slate-100 dark:border-slate-700 animate-fade-in">
        
        <div className="text-center mb-6">
          <img 
            src="/assets/logo-intro.png" 
            alt="Arti Millo Logo" 
            className="w-24 h-auto mx-auto mb-4 object-contain"
          />
        </div>

        <Auth
          supabaseClient={supabase}
          providers={[]}
          appearance={{
            theme: ThemeSupa,
            variables: {
              default: {
                colors: {
                  brand: BRAND[600], // Saturated green for primary button text contrast
                  brandAccent: BRAND.ACCENT,
                  defaultButtonBackground: BRAND[50],
                  defaultButtonBackgroundHover: BRAND[100],
                  defaultButtonBorder: BRAND[300],
                  inputBackground: '#ffffff',
                  inputBorder: '#e6e6e6',
                },
              },
              dark: {
                colors: {
                  brand: BRAND[300], // Light green for dark mode accessibility
                  brandAccent: BRAND[500],
                  defaultButtonBackground: '#0f172a',
                  defaultButtonBackgroundHover: '#0b1220',
                  defaultButtonBorder: '#1f2937',
                  inputBackground: '#0f172a',
                  inputBorder: '#1f2937',
                },
              },
            },
          }}
          theme={themeMode}
          localization={{
            variables: {
              sign_in: {
                email_label: 'Email',
                email_input_placeholder: 'es. mario.rossi@email.it',
                password_label: 'Password',
                password_input_placeholder: 'Inserisci la tua password',
                button_label: 'Accedi',
                link_text: 'Non hai un account? Registrati',
              },
              sign_up: {
                email_label: 'Email',
                email_input_placeholder: 'es. mario.rossi@email.it',
                password_label: 'Password',
                password_input_placeholder: 'Scegli una password sicura',
                button_label: 'Registrati',
                link_text: 'Hai già un account? Accedi',
              },
              forgotten_password: {
                link_text: 'Password dimenticata?',
                email_label: 'Email per recupero',
                email_input_placeholder: 'Inserisci la email per il recupero'
              }
            },
          }}
        />
      </div>
    </div>
  );
};