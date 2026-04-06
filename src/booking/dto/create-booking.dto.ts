import { IsArray, IsUUID, IsObject, IsOptional, IsString, ArrayMinSize } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class PaymentDetailsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  payment_method_id?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  payment_intent_id?: string;

  @ApiPropertyOptional({ default: 'brl' })
  @IsOptional()
  @IsString()
  currency?: string = 'brl';
}

export class CreateBookingDto {
  @ApiProperty({ type: [String], description: 'Array of ticket IDs' })
  @IsArray()
  @ArrayMinSize(1)
  @IsUUID('4', { each: true })
  tickets: string[];

  @ApiProperty({ description: 'User ID' })
  @IsUUID('4')
  user_id: string;

  @ApiProperty({ type: PaymentDetailsDto })
  @IsObject()
  payment_details: PaymentDetailsDto;

  @ApiProperty({ description: 'Reservation ID from the reserve step' })
  @IsUUID('4')
  reservation_id: string;

  @ApiPropertyOptional({ description: 'Idempotency key' })
  @IsOptional()
  @IsString()
  idempotency_key?: string;
}
