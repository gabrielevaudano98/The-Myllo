import { Brand } from '../components/Header';
import React from 'react';
import { Auth } from '@supabase/auth-ui-react';
import { ThemeSupa } from '@supabase/auth-ui-shared';
import { supabase } from '../integrations/neon/client';

export const Login: React.FC = () => {
  const themeMode = typeof document !== 'undefined' && document.documentElement.classList.contains('dark') ? 'dark' : 'light';

  const BRAND = {50:'#f9faf8',100:'#e9efeb',300:'#1a534c',500:'#145248',600:'#103f39',ACCENT:'#21645a'};
  return (
    <div className="welcome">
      <aside><Brand/><h1>Dal sopralluogo<br/>al preventivo.</h1>
        <p>Misura pareti e soffitti, scegli le finiture e prepara il preventivo in PDF per il cliente.</p>
        <div className="paper" aria-hidden="true"><div/><div/><div/></div>
      </aside>
      <div className="access">
        <h2>Area di lavoro</h2>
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
                link_text: 'Hai già un account? Accedi',
              },
              sign_up: {
                email_label: 'Email',
                email_input_placeholder: 'es. mario.rossi@email.it',
                password_label: 'Password',
                password_input_placeholder: 'Scegli una password sicura',
                button_label: 'Registrati',
                link_text: 'Non hai un account? Registrati',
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