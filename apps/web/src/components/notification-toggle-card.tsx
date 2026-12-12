import React,{useId} from 'react';
export function NotificationToggleCard({title,description,enabled,disabled,onToggle,notice,children}:{title:string;description:string;enabled:boolean;disabled?:boolean;onToggle:()=>void;notice?:string;children?:React.ReactNode}){
 const descriptionId=useId();
 return <section className="panel notification-toggle-card"><div className="notification-toggle-copy"><h2>{title}</h2><p id={descriptionId}>{description}</p>{children}{notice&&<p className="notification-toggle-notice">{notice}</p>}</div><div className="notification-switch-control"><button type="button" role="switch" aria-label={title} aria-describedby={descriptionId} aria-checked={enabled} disabled={disabled} onClick={onToggle} className="notification-switch"><span/></button><span aria-hidden="true">{enabled?'On':'Off'}</span></div></section>;
}
