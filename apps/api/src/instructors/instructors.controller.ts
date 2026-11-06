import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { CreateInstructorDto } from './dto/create-instructor.dto';
import { ListInstructorsQueryDto } from './dto/list-instructors-query.dto';
import { UpdateInstructorDto } from './dto/update-instructor.dto';
import { InstructorsService } from './instructors.service';

@Controller('instructors')
export class InstructorsController {
  constructor(private readonly instructorsService: InstructorsService) {}

  @Get('lookup')
  lookup(@Query() query: ListInstructorsQueryDto) { return this.instructorsService.lookup(query); }

  @Get()
  list(@Query() query: ListInstructorsQueryDto) { return this.instructorsService.list(query); }

  @Get(':id')
  getById(@Param('id', new ParseUUIDPipe()) id: string) { return this.instructorsService.getById(id); }

  @Post()
  create(@Body() dto: CreateInstructorDto) { return this.instructorsService.create(dto); }

  @Patch(':id')
  update(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateInstructorDto) {
    return this.instructorsService.update(id, dto);
  }
}
