export interface Config {
  databaseUrl: string;
  jwtSecret: string;
  otpPepper: string;
  port: number;
  takeRateBps: number;
  /** 'fake' auto-succeeds call-out payments: development and tests only. */
  paymentsProvider: 'fake' | 'paystack';
  nodeEnv: string;
  /** Place search and geocoding vendor. Defaults to 'google' when a server key is set, else 'fake'. */
  geoProvider?: 'fake' | 'google';
  googleMapsServerKey?: string;
  /** Browser origins allowed to call the API (Expo web in development). Native apps need none. */
  corsOrigins?: string[];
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
    googleMapsServerKey: env.GOOGLE_MAPS_SERVER_KEY || undefined,
    geoProvider: (env.GEO_PROVIDER as Config['geoProvider']) ?? (env.GOOGLE_MAPS_SERVER_KEY ? 'google' : 'fake'),
    corsOrigins: env.CORS_ORIGINS ? env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean) : [],
  };
  if (cfg.geoProvider === 'google' && !cfg.googleMapsServerKey) throw new Error('GEO_PROVIDER=google needs GOOGLE_MAPS_SERVER_KEY');
  if (nodeEnv === 'production') {
    if (cfg.paymentsProvider === 'fake') throw new Error('PAYMENTS_PROVIDER=fake is not allowed in production');
    if (cfg.geoProvider === 'fake') throw new Error('GEO_PROVIDER=fake (offline place list) is not allowed in production');
    if (cfg.jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters in production');
  }
  return cfg;
}
