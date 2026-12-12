import { IsOptional, IsString, MaxLength } from 'class-validator';

export class CheckInDto {
  @IsOptional()
  @IsString()
  @MaxLength(128)
  qrToken?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  ticketCode?: string;
}
