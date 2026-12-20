import React from 'react';
import '../../src/styles/ui.css';

export interface EmptyStateProps {
  title: string;
  /** What this place is for and how it gets filled (one or two sentences). */
  description?: React.ReactNode;
  /** Decorative Lucide icon (24px), optional: no icon tile. */
  icon?: React.ReactNode;
  /** The direct pathway: usually one primary Button. */
  action?: React.ReactNode;
  secondaryAction?: React.ReactNode;
  headingLevel?: 2 | 3;
  align?: 'start' | 'center';
  className?: string;
}

/** Empty list / zero results / first run. Distinguish "nothing yet" from "no matches" in copy. */
export const EmptyState: React.FC<EmptyStateProps> = ({ title, description, icon, action, secondaryAction, headingLevel = 2, align = 'start', className = '' }) => {
  const Heading = `h${headingLevel}` as 'h2';
  return (
    <div className={`ui-empty ${align === 'center' ? 'ui-empty--center' : ''} ${className}`}>
      {icon && <span className="ui-empty__icon" aria-hidden="true">{icon}</span>}
      <Heading className="ui-empty__title">{title}</Heading>
      {description && <p className="ui-empty__description">{description}</p>}
      {(action || secondaryAction) && <div className="ui-empty__actions">{action}{secondaryAction}</div>}
    </div>
  );
};

export default EmptyState;
