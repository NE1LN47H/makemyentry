import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class RegisterPushTokenDto {
  @IsString()
  @MaxLength(255)
  @Matches(/^(Expo|Exponent)PushToken\[[^\]]+\]$/, {
    message: 'expoPushToken must be a valid Expo push token',
  })
  expoPushToken: string;

  @IsOptional()
  @IsIn(['expo', 'ios', 'android'])
  platform?: 'expo' | 'ios' | 'android';
}
