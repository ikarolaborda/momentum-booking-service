import { Controller, Post, Body, Logger, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { BookingService } from './booking.service';
import { CreateBookingDto } from './dto/create-booking.dto';

@ApiTags('Bookings')
@Controller('booking')
export class BookingController {
  private readonly logger = new Logger(BookingController.name);

  constructor(private readonly bookingService: BookingService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Finalize booking with payment' })
  @ApiResponse({ status: 201, description: 'Booking created successfully' })
  @ApiResponse({ status: 404, description: 'Reservation not found or expired' })
  @ApiResponse({ status: 409, description: 'Booking conflict' })
  async createBooking(@Body() dto: CreateBookingDto) {
    this.logger.log(`Booking request: user=${dto.user_id}, reservation=${dto.reservation_id}`);
    return this.bookingService.createBooking(dto);
  }
}
