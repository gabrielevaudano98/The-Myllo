import React from 'react';
import type { CompanySettings } from '../../types';
import type { Route } from '../navigation/routes';
import { settingsIndex, type SettingsEntryId } from './SettingsPageEntries';
import { SettingsNav } from './SettingsNav';
import '../styles/settings.css';

/** The topics that are screens of their own (prices, texts, look of the PDF, data, trash), beside the same sidebar as the others. */
export const SettingsFrame: React.FC<{
  current: SettingsEntryId;
  settings: CompanySettings;
  onOpen: (route: Route, options?: { replace?: boolean }) => void;
  children: React.ReactNode;
}> = ({ current, settings, onOpen, children }) => (
  <div className="settings-page settings-frame">
    <div className="settings-layout">
      {/* The sidebar shows titles only: the state of each topic belongs to the index. */}
      <SettingsNav groups={settingsIndex({ settings, theme: 'system', collaborators: { count: 1, invites: 0, owner: true } })} current={current}
        onOpen={entry => { if (entry.id !== current) onOpen(entry.route, { replace: true }); }} />
      <div className="settings-frame__content">{children}</div>
    </div>
  </div>
);
