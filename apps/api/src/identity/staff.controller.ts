import {Body,Controller,Get,Param,ParseUUIDPipe,Post,Query,Patch} from '@nestjs/common';import {Equals,IsEmail,IsIn,IsOptional,IsString,IsUUID,MaxLength,MinLength,Matches,IsISO31661Alpha2,IsInt,Min,Max} from 'class-validator';import {Transform,Type} from 'class-transformer';import {StaffService,StaffInviteInput} from './staff.service';import {IdentityOnly} from './workspace.guard';import {DemoOrganizationService} from '../common/demo-organization.service';import {OrganizationSetupService,SetupProfile} from './organization-setup.service';import {PaginationQueryDto} from '../common/dto/pagination-query.dto';
const trim=({value}:{value:unknown})=>typeof value==='string'?value.trim():value;
class StaffPageDto extends PaginationQueryDto{@Type(()=>Number) @IsInt() @Min(1) @Max(10000) memberPage=1}
class InviteDto implements StaffInviteInput{@Transform(trim) @IsEmail() @MaxLength(254) email!:string;@IsIn(['ADMINISTRATOR','INSTRUCTOR'])role!:'ADMINISTRATOR'|'INSTRUCTOR';@IsOptional() @IsUUID()instructorId?:string;@IsUUID()idempotencyKey!:string;@Equals(true)confirmed!:true}
class TokenDto{@IsString() @Matches(/^[a-f0-9-]{36}\.[A-Za-z0-9_-]{43}$/)token!:string}
class AcceptDto extends TokenDto{@Equals(true)confirmed!:true}
class ReviewDto{@Equals(true)confirmed!:true}
class ProfileDto implements SetupProfile{
 @Transform(trim) @IsString() @MinLength(2) @MaxLength(120)name!:string;
 @Transform(trim) @IsString() @MinLength(2) @MaxLength(80)organizationType!:string;
 @Transform(trim) @IsEmail() @MaxLength(254)businessEmail!:string;
 @Transform(trim) @Matches(/^\+?[\d(). -]{7,30}$/)businessPhone!:string;
 @Transform(trim) @IsString() @MinLength(3) @MaxLength(500)businessAddress!:string;
 @IsISO31661Alpha2()country!:string;@Matches(/^[A-Z]{3}$/)currency!:string;
}
@Controller('organization/staff')export class StaffController{constructor(private staff:StaffService){}@Get()list(@Query()q:StaffPageDto){return this.staff.list(q.page,q.pageSize,q.memberPage).then(data=>({data}))}@Post('invite')invite(@Body()dto:InviteDto){return this.staff.invite(dto).then(data=>({data}))}@Post('invitations/:id/revoke')revoke(@Param('id',ParseUUIDPipe)id:string){return this.staff.revoke(id).then(data=>({data}))}}
@Controller('staff/invitation')@IdentityOnly()export class StaffAcceptanceController{constructor(private staff:StaffService){}@Post('review')review(@Body()dto:TokenDto){return this.staff.review(dto.token).then(data=>({data}))}@Post('accept')accept(@Body()dto:AcceptDto){return this.staff.accept(dto.token).then(data=>({data}))}}
@Controller('organization/setup')export class OrganizationSetupController{constructor(private setup:OrganizationSetupService,private scope:DemoOrganizationService){}@Get()async get(){return{data:await this.setup.get(await this.scope.getId())}}@Post(':step/review')async review(@Param('step')step:string,@Body()_dto:ReviewDto){return{data:await this.setup.review(await this.scope.getId(),step)}}@Patch('profile')async profile(@Body()dto:ProfileDto){return{data:await this.setup.saveProfile(await this.scope.getId(),dto)}}}
