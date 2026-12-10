import {useState} from 'react';

export function Disclosure({label,children,...props}) {
  const [expanded,setExpanded]=useState(false);
  return <details {...props} onToggle={event=>setExpanded(event.currentTarget.open)}>
    <summary aria-expanded={expanded}>{label}</summary>
    {children}
  </details>;
}
