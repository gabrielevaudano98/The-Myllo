import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

const Portal: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [container] = useState(() => {
    const el = document.createElement('div');
    el.className = 'arti-portal';
    return el;
  });

  useEffect(() => {
    document.body.appendChild(container);
    return () => {
      if (container.parentNode) container.parentNode.removeChild(container);
    };
  }, [container]);

  return createPortal(children, container);
};

export default Portal;