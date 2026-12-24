import React from 'react';
import { SettingsPage, type SettingsPageProps } from '../components/SettingsPage';

export const SettingsScreen: React.FC<SettingsPageProps> = props => (
  <div className="mx-auto">
    <SettingsPage {...props} />
  </div>
);
