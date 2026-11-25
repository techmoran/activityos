import {ArrayMinSize,ArrayMaxSize,IsIn,IsArray,IsBoolean} from 'class-validator';
export class SchedulingPreferencesDto {
 @IsBoolean() acceptMakeUpBookingsByDefault!:boolean;
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(1) @IsIn(['SAME_CLASS_GROUP'],{each:true}) eligibleReplacementCriteria:string[]=['SAME_CLASS_GROUP'];
}
