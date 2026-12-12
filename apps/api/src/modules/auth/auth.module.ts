import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { APP_ENV } from '../../config/config.module.js';
import type { AppEnv } from '../../config/env.js';
import { JWT_ALGORITHM } from './auth.constants.js';
import { AuthTokenService } from './auth-token.service.js';
import { AuthController } from './auth.controller.js';
import { AuthRepository } from './auth.repository.js';
import { AuthService } from './auth.service.js';
import { JwtStrategy } from './jwt.strategy.js';

@Module({
  imports: [
    PassportModule,
    JwtModule.registerAsync({
      inject: [APP_ENV],
      useFactory: (env: AppEnv) => ({
        secret: env.JWT_SECRET,
        signOptions: { algorithm: JWT_ALGORITHM, expiresIn: env.JWT_TTL_HOURS * 60 * 60 },
        verifyOptions: { algorithms: [JWT_ALGORITHM] },
      }),
    }),
  ],
  controllers: [AuthController],
  // JwtStrategy 는 Passport 에 'jwt' 이름으로 등록되어 전역 JwtAuthGuard 가 사용한다
  providers: [AuthRepository, AuthTokenService, AuthService, JwtStrategy],
})
export class AuthModule {}
