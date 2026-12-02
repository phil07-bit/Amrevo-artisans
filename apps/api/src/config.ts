export interface Config {
  databaseUrl: string;
  jwtSecret: string;
  otpPepper: string;
  port: number;
  takeRateBps: number;
  /** 'fake' auto-succeeds call-out payments: development and tests only. */
  paymentsProvider: 'fake' | 'paystack';
  nodeEnv: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const need = (k: string) => {
    const v = env[k];
    if (!v) throw new Error(`Missing required environment variable ${k}`);
    return v;
  };
  const nodeEnv = env.NODE_ENV ?? 'development';
  const cfg: Config = {
    databaseUrl: need('DATABASE_URL'),
    jwtSecret: need('JWT_SECRET'),
    otpPepper: need('OTP_PEPPER'),
    port: Number(env.PORT ?? 3000),
    takeRateBps: Number(env.TAKE_RATE_BPS ?? 1300),
    paymentsProvider: (env.PAYMENTS_PROVIDER ?? 'fake') as Config['paymentsProvider'],
    nodeEnv,
  };
  if (nodeEnv === 'production') {
    if (cfg.paymentsProvider === 'fake') throw new Error('PAYMENTS_PROVIDER=fake is not allowed in production');
    if (cfg.jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters in production');
  }
  return cfg;
}
