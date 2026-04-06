import { Controller, Post, Body, Logger, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { ReservationService } from './reservation.service';
import { CreateReservationDto } from './dto/create-reservation.dto';

@ApiTags('Reservations')
@Controller('reserve')
export class ReservationController {
  private readonly logger = new Logger(ReservationController.name);

  constructor(private readonly reservationService: ReservationService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Reserve tickets for an event' })
  @ApiResponse({ status: 201, description: 'Tickets reserved successfully' })
  @ApiResponse({ status: 409, description: 'One or more tickets are no longer available' })
  @ApiResponse({ status: 422, description: 'Invalid ticket IDs' })
  async reserve(@Body() dto: CreateReservationDto) {
    this.logger.log(`Reservation request: user=${dto.user_id}, tickets=${dto.tickets.length}`);
    return this.reservationService.createReservation(dto);
  }
}
