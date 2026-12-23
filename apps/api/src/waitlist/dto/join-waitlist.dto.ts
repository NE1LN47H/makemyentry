import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class JoinWaitlistDto {
  @IsInt()
  @Min(1)
  quantity: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  accessCode?: string;
}
