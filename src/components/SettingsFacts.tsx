import React from 'react';
import type { LucideIcon } from 'lucide-react';

export interface SettingsFact { icon: LucideIcon; title: string; text: React.ReactNode }

/** What a choice changes, one line each: picture, name, explanation. `muted` while it is switched off. */
export const SettingsFacts: React.FC<{ facts: SettingsFact[]; muted?: boolean }> = ({ facts, muted }) => (
  <dl className="settings-facts" data-muted={muted || undefined}>
    {facts.map(({ icon: Icon, title, text }) => (
      <div key={title}>
        <span className="settings-facts__icon" aria-hidden="true"><Icon size={20} /></span>
        <dt>{title}</dt>
        <dd>{text}</dd>
      </div>
    ))}
  </dl>
);
