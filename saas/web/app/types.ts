export type Profile={name:string,skills:string[],languages:string[],locations:string[],roles:string[],startDate:string,months:number,needsSponsorship:boolean,paidOnly:boolean,workMode:'Any'|'On-site'|'Hybrid'|'Remote',education:string,experience:string,timezone:string}
export type Stage='Saved'|'Applied'|'Interview'|'Offer'|'Rejected'|'Closed'
export type Job={company:string,role:string,location:string,url:string,description:string,pay:'Paid'|'Unpaid'|'Unknown',sponsorship:'Yes'|'No'|'Unknown',workMode:Profile['workMode']}
export type Application=Job & {id:string,stage:Stage,notes:string,contact:string,followUp:string,applied:string,interview:string,reply:string,drafts:Record<string,string>}
export type Me={auth:'google'|'password',email:string,profile:Profile,plan:'free'|'pro'|'premium'}
export type Match=Job & {score:number,reasons:string[],checks:string[],source:string}

export type PanelProps = {
  me: Me;
  apps: Application[];
  onMe: (me: Me) => void;
  onApp: (app: Application) => void;
  onLogout: () => void;
  onboarding?: boolean;
  go?: (tab: string) => void;
  selectedId?: string;
};
