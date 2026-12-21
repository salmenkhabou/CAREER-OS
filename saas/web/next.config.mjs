const upstream = process.env.INTERNAL_API_URL || 'http://127.0.0.1:4000'
export default {
  poweredByHeader: false,
  async rewrites() {
    return [{source:'/api/:path*',destination:upstream + '/api/:path*'}]
  },
  async headers() {
    return [{source:'/:path*',headers:[
      {key:'X-Content-Type-Options',value:'nosniff'},
      {key:'Referrer-Policy',value:'no-referrer'},
      {key:'X-Frame-Options',value:'DENY'},
      {key:'Permissions-Policy',value:'camera=(), microphone=(), geolocation=()'},
      {key:'Content-Security-Policy',value:"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; script-src 'self' 'unsafe-inline'" + (process.env.NODE_ENV==='development'?" 'unsafe-eval'":"")}
    ]}]
  }
}
