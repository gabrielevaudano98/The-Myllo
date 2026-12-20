import React from 'react';
import '../../src/styles/ui.css';

export interface CardProps extends Omit<React.HTMLAttributes<HTMLElement>, 'title'> {
  as?: 'section' | 'div' | 'article' | 'fieldset';
  tone?: 'surface' | 'sunken';
  padding?: 'none' | 'md' | 'lg';
  title?: React.ReactNode;
  headingLevel?: 2 | 3 | 4;
  description?: React.ReactNode;
  /** Secondary actions aligned with the title (max two; more go in a Menu). */
  actions?: React.ReactNode;
}

/** Flat panel with hairline border. Never nest a Card inside a Card: use dividers or headings. */
export const Card: React.FC<CardProps> = ({
  as: Tag = 'section', tone = 'surface', padding = 'md', title, headingLevel = 2, description, actions, className = '', children, ...props
}) => {
  const Heading = `h${headingLevel}` as 'h2';
  const classes = ['ui-card', tone === 'sunken' && 'ui-card--sunken', padding === 'none' && 'ui-card--flush', padding === 'lg' && 'ui-card--lg', className].filter(Boolean).join(' ');
  return (
    <Tag className={classes} {...props}>
      {(title || actions) && (
        <header className="ui-card__header">
          <div>
            {title && <Heading className="ui-card__title">{title}</Heading>}
            {description && <p className="ui-card__description">{description}</p>}
          </div>
          {actions && <div className="ui-card__actions">{actions}</div>}
        </header>
      )}
      {children}
    </Tag>
  );
};

export default Card;
