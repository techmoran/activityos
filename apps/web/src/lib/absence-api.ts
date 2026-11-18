import type { PolicyRule } from './policy-api';
import { ApiError,apiRequest,jsonBody,type PaginationMetadata } from './management-api';
export type AbsenceRequest = {
 decision?:{eligible:boolean;reasons:string[]};entitlement?:{id:string;issuanceBasis:string;expiresAt:string;availableQuantity:number;sourceState:string}|null;
 id:string;studentId:string;state:'RECORDED'|'ACKNOWLEDGED'|'REJECTED'|'WITHDRAWN';eligibility:string;reason:string;
 student:{id:string;firstName:string;lastName:string};classGroup:{id:string;name:string};enrollmentId:string;
 startsAt:string;endsAt:string;timeZone:string;recordedAt:string;claimedNoticeAt:string|null;
 sourceKind:'RECURRING'|'SESSION';sourceOccurrenceDate:string|null;rootSessionId:string|null;resolvedSessionId:string|null;
 reviewReason:string|null;withdrawalReason:string|null;overrideNotice:boolean;
 policyVersion:PolicyRule|null;
 classGroupPolicyVersion?:PolicyRule|null;resolvedPolicy?:PolicyRule|null;
 noticeEvaluation:{noticeResult:string;deadline:string;attendanceVerification:string;creditIssued:false};
 events?:Array<{id:string;eventType:string;occurredAt:string;previousState:string|null;newState:string;reason:string;actorId:string|null}>;
};
export type AbsenceList = {items:AbsenceRequest[];pagination:PaginationMetadata;organization:{timezone:string};range:{fromDate:string;toDate:string}};
export const absenceGet=<T>(path:string,signal:AbortSignal)=>apiRequest<T>(path,{signal});
export const absenceCommand=<T>(path:string,body:unknown,signal:AbortSignal)=>apiRequest<T>(path,{method:'POST',signal,...jsonBody(body)});
export const absenceError=(cause:unknown)=>cause instanceof ApiError?`${cause.message}${cause.fields?` ${Object.values(cause.fields).join(' ')}`:''}`:cause instanceof Error?cause.message:'Could not complete the absence request.';
