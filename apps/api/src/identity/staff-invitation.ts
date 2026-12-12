import {createHmac,timingSafeEqual} from 'node:crypto';
import {GoneException,ServiceUnavailableException} from '@nestjs/common';
import {invitationLink} from '../families/guardian-invitation';
function signature(id:string){const secret=process.env.GUARDIAN_INVITATION_SECRET;if(!secret||secret.length<32)throw new ServiceUnavailableException('Staff invitations are unavailable until email delivery is configured.');return createHmac('sha256',secret).update('activityos:staff-invitation:v1:'+id).digest()}
export function staffInvitationLink(id:string){const url=new URL(invitationLink(id));url.pathname='/staff/invite';url.hash=id+'.'+signature(id).toString('base64url');return url.href}
export function staffInvitationId(token:string){if(!/^[a-f0-9-]{36}\.[A-Za-z0-9_-]{43}$/.test(token))throw new GoneException('This staff invitation is unavailable.');const[id,encoded]=token.split('.'),provided=Buffer.from(encoded,'base64url'),expected=signature(id);if(provided.length!==expected.length||!timingSafeEqual(provided,expected))throw new GoneException('This staff invitation is unavailable.');return id}
