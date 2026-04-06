import { IsArray, IsUUID, IsOptional, IsString, ArrayMinSize } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateReservationDto {
  @ApiProperty({ type: [String], description: 'Array of ticket IDs to reserve' })
  @IsArray()
  @ArrayMinSize(1)
  @IsUUID('4', { each: true })
  tickets: string[];

  @ApiProperty({ description: 'User ID making the reservation' })
  @IsUUID('4')
  user_id: string;

  @ApiPropertyOptional({ description: 'Idempotency key to prevent duplicate reservations' })
  @IsOptional()
  @IsString()
  idempotency_key?: string;
}
