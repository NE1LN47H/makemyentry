export interface AuthUserDto {
  id: string;
  name: string;
  email: string;
  imageUrl: string | null;
  emailVerifiedAt: Date | null;
  createdAt: Date;
}
