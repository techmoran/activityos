import {Body,Controller,Get,Patch,Query} from '@nestjs/common';
import {IsBoolean,IsOptional,ValidateIf,IsInt,Min,Max} from 'class-validator';
import {NotificationSettingsService} from './notification-settings.service';
import {PaginationQueryDto} from '../common/dto/pagination-query.dto';
class SaveNotificationsDto {
 @ValidateIf((_o,v)=>v!==undefined) @IsBoolean() classRemindersEnabled?:boolean;
 @ValidateIf((_o,v)=>v!==undefined) @IsInt() @Min(1) @Max(168) classReminderHours?:number;
 @ValidateIf((_o,v)=>v!==undefined) @IsBoolean() sessionReschedulesEnabled?:boolean;
 @ValidateIf((_o,v)=>v!==undefined) @IsBoolean() sessionCancellationsEnabled?:boolean;
 @ValidateIf((_o,v)=>v!==undefined) @IsBoolean() guardianInvitationsEnabled?:boolean;
 @ValidateIf((_o,v)=>v!==undefined) @IsBoolean() makeUpBookingConfirmationsEnabled?:boolean;
 @ValidateIf((_o,v)=>v!==undefined) @IsBoolean() makeUpBookingCancellationsEnabled?:boolean;
 @IsOptional() @IsBoolean() resumePendingInvitations?:boolean;
 @IsOptional() @IsBoolean() resumeQueuedEmails?:boolean;
}
@Controller('organization/notifications')
export class NotificationSettingsController {
 constructor(private service:NotificationSettingsService){}
 @Get()async get(){return{data:await this.service.get()};}
 @Patch()async save(@Body()dto:SaveNotificationsDto){return{data:await this.service.save(dto.guardianInvitationsEnabled,dto.resumePendingInvitations??dto.resumeQueuedEmails??false,{confirmations:dto.makeUpBookingConfirmationsEnabled,cancellations:dto.makeUpBookingCancellationsEnabled},{reschedules:dto.sessionReschedulesEnabled,cancellations:dto.sessionCancellationsEnabled},{enabled:dto.classRemindersEnabled,hours:dto.classReminderHours})};}
 @Get('reminder-history')reminderHistory(@Query()dto:PaginationQueryDto){return this.service.reminderHistory(dto);}
 @Get('session-history')sessionHistory(@Query()dto:PaginationQueryDto){return this.service.sessionHistory(dto);}
 @Get('booking-history')bookingHistory(@Query()dto:PaginationQueryDto){return this.service.bookingHistory(dto);}
 @Get('history')history(@Query()dto:PaginationQueryDto){return this.service.history(dto);}
}
