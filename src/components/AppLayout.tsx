import React from 'react';
import { Header } from './Header';

interface AppLayoutProps {
  onOpenSettings: () => void;
  children: React.ReactNode;
}

/**
 * AppLayout
 * - Provides consistent responsive container and safe-area handling across pages
 * - Renders Header and a centered content container with mobile-first padding
 * - Adds a small footer and ensures main content is scrollable and doesn't overflow on small screens
 */
const AppLayout: React.FC<AppLayoutProps> = ({ onOpenSettings, children }) => {
  return (
    <div className="safe-app min-h-screen flex flex-col studio text-slate-900 dark:text-slate-100">
      <Header onOpenSettings={onOpenSettings} />

      {/* Scrollable main area */}
      <div className="flex-1 overflow-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 md:py-8">
          {/* Constrain content width and keep mobile-first spacing */}
          <div className="w-full">{children}</div>
        </div>
      </div>


    </div>
  );
};

export default AppLayout;