import React from 'react';
import { Header, type WorkspaceSection } from './Header';
import { InstallGuide } from './InstallGuide';
import { UpdateBanner } from './UpdateBanner';
import '../styles/workspace.css';

interface AppLayoutProps {
  section: WorkspaceSection;
  onNavigate?: (section: WorkspaceSection) => void;
  children: React.ReactNode;
}

// The skip link moves focus without writing `#workspace-main` into the URL,
// which would otherwise replace the screen's route in the address bar.
const skipToMain = (event: React.MouseEvent<HTMLAnchorElement>) => {
  const main = document.getElementById('workspace-main');
  if (!main) return;
  event.preventDefault();
  main.focus();
  main.scrollIntoView({ block: 'start' });
};

const AppLayout: React.FC<AppLayoutProps> = ({ section, onNavigate, children }) => (
  <div className={`safe-app studio workspace${onNavigate ? ' workspace--nav' : ''}`}>
    <a className="skip-link" href="#workspace-main" onClick={skipToMain}>Vai al contenuto</a>
    <Header section={section} onNavigate={onNavigate} />
    <UpdateBanner />
    <InstallGuide />
    {children}
  </div>
);

export default AppLayout;
