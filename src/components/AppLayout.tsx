import React from 'react';
import { Header, type WorkspaceSection } from './Header';
import '../styles/workspace.css';

interface AppLayoutProps {
  section: WorkspaceSection;
  onNavigate?: (section: WorkspaceSection) => void;
  children: React.ReactNode;
}

const AppLayout: React.FC<AppLayoutProps> = ({ section, onNavigate, children }) => (
  <div className="safe-app studio workspace">
    <a className="skip-link" href="#workspace-main">Vai al contenuto</a>
    <Header section={section} onNavigate={onNavigate} />
    {children}
  </div>
);

export default AppLayout;
