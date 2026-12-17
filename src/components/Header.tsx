import React from 'react';
import { Settings } from 'lucide-react';

export function Brand() {
  return <div className="brand"><img alt="" width="40" height="40" src="/mark.svg"/>The Myllo</div>;
}
export function Header({onOpenSettings}: {onOpenSettings: () => void}) {
  return <header className="mast"><div className="line"><Brand/>
    <button className="quiet" onClick={onOpenSettings}><Settings size={19}/>Impostazioni</button>
  </div></header>;
}
