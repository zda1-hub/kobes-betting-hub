module.exports={
 poweredByHeader:false,devIndicators:false,outputFileTracingRoot:__dirname,
 async headers(){return [{source:'/:path*',headers:[
 {key:'X-Content-Type-Options',value:'nosniff'},
 {key:'Referrer-Policy',value:'no-referrer'},
 {key:'Content-Security-Policy',value:"frame-ancestors 'none'; object-src 'none'; base-uri 'self'"},
 {key:'X-Robots-Tag',value:'noindex, nofollow'}
 ]}]}
}
