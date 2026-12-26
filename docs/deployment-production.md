# Virtual Aroona - Production Deployment Guide

## 🎯 Production Readiness Checklist

### ✅ Pre-Deployment Requirements

**Infrastructure:**
- [ ] Managed PostgreSQL with pgvector (Aiven, AWS RDS, or Google Cloud SQL)
- [ ] SSL certificates configured
- [ ] Domain names registered and DNS configured
- [ ] CDN setup for static assets (optional but recommended)
- [ ] Monitoring and logging infrastructure (Sentry, DataDog, etc.)

**API Keys and Services:**
- [ ] OpenRouter API key with sufficient credits
- [ ] Deepgram API key for STT/TTS
- [ ] Database connection string
- [ ] Secure admin credentials generated
- [ ] JWT secrets generated

**Security:**
- [ ] Environment variables properly secured
- [ ] Rate limiting configured
- [ ] CORS origins restricted to production domains
- [ ] Database access restricted to application IPs
- [ ] SSL/TLS enabled for all endpoints

## 🚀 Deployment Steps

### Step 1: Environment Setup

1. **Copy production environment template:**
   ```bash
   cp apps/api/.env.example apps/api/.env
   ```

2. **Update all configuration values:**
   ```bash
   # Edit .env with your production values
   nano .env
   ```

3. **Validate configuration:**
   ```bash
   npm run validate-config  # Add this script to validate all required env vars
   ```

### Step 2: Database Setup

1. **Create production database:**
   ```sql
   CREATE DATABASE virtual_aroona_prod;
   ```

2. **Apply schema:**
   ```bash
   npm run setup-db
   ```

3. **Ingest knowledge base:**
   ```bash
   npm run ingest
   ```

4. **Verify data:**
   ```bash
   npm run verify-kb  # Check knowledge chunks are properly embedded
   ```

### Step 3: Knowledge Base Validation

1. **Run production test suite:**
   ```bash
   npm run test-production
   ```

2. **Verify all test scenarios pass:**
   - Recruiter scenarios: >90% pass rate
   - Developer scenarios: >85% pass rate  
   - Business owner scenarios: >85% pass rate
   - Expert scenarios: >80% pass rate

3. **Address any failing scenarios by improving knowledge base content**

### Step 4: Container Deployment

1. **Build production images:**
   ```bash
   docker-compose -f docker-compose.production.yml build
   ```

2. **Deploy services:**
   ```bash
   docker-compose -f docker-compose.production.yml up -d
   ```

3. **Verify health checks:**
   ```bash
   docker-compose -f docker-compose.production.yml ps
   curl -f http://localhost:3000/health
   curl -f http://localhost:7860/health
   ```

### Step 5: Load Testing

1. **Test concurrent voice sessions:**
   ```bash
   npm run load-test-voice  # Simulate 10-20 concurrent conversations
   ```

2. **Test API endpoints under load:**
   ```bash
   npm run load-test-api   # Test chat API performance
   ```

3. **Monitor resource usage:**
   - CPU usage should stay <70% under normal load
   - Memory usage should be stable (no leaks)
   - Response times should be <2s for 95% of requests

## 🔧 Production Configuration

### Nginx Configuration

```nginx
upstream backend {
    server backend:3000;
}

upstream voice-service {
    server voice-service:7860;
}

upstream frontend {
    server frontend:3000;
}

server {
    listen 80;
    server_name your-domain.com;
    return 301 https://$server_name$request_uri;
}

server {
    listen 443 ssl http2;
    server_name your-domain.com;
    
    ssl_certificate /etc/nginx/ssl/cert.pem;
    ssl_certificate_key /etc/nginx/ssl/key.pem;
    
    # Frontend
    location / {
        proxy_pass http://frontend;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    
    # Backend API
    location /api/ {
        proxy_pass http://backend/;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        
        # Timeout settings for AI responses
        proxy_read_timeout 60s;
        proxy_connect_timeout 10s;
        proxy_send_timeout 10s;
    }
    
    # Voice WebSocket
    location /voice/ws {
        proxy_pass http://voice-service/ws;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        
        # WebSocket timeout settings
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
```

### Database Performance Tuning

```sql
-- Optimize for vector similarity search
SET maintenance_work_mem = '512MB';
SET max_parallel_workers = 4;
SET max_parallel_workers_per_gather = 2;

-- Create optimized indexes
CREATE INDEX CONCURRENTLY IF NOT EXISTS knowledge_chunks_embedding_cosine_idx 
ON knowledge_chunks USING ivfflat (embedding vector_cosine_ops) 
WITH (lists = 100);

-- Analyze tables for query optimization
ANALYZE knowledge_chunks;
```

## 📊 Monitoring and Alerting

### Key Metrics to Monitor

1. **Voice Service Performance:**
   - Average response latency (target: <2s)
   - STT accuracy and failures
   - TTS synthesis success rate
   - Concurrent session count

2. **Knowledge Base Quality:**
   - Average similarity scores for queries
   - Handoff trigger rate (target: <10%)
   - User satisfaction scores

3. **System Health:**
   - Database connection pool usage
   - API error rates
   - Memory and CPU utilization
   - WebSocket connection stability

### Alerting Rules

```yaml
# Example alerting configuration (adapt to your monitoring system)
alerts:
  - name: high_response_latency
    condition: avg_response_time > 5000ms
    severity: warning
    
  - name: high_error_rate
    condition: error_rate > 5%
    severity: critical
    
  - name: voice_service_down
    condition: voice_service_health_check_failed
    severity: critical
    
  - name: database_connection_pool_exhausted
    condition: db_pool_usage > 90%
    severity: warning
```

## 🔒 Security Considerations

### API Security
- Rate limiting: 100 requests/minute per IP for chat API
- WebSocket connection limits: 5 concurrent per IP
- Input validation and sanitization
- CORS restrictions to production domains only

### Data Privacy
- No conversation content stored in logs
- Encryption at rest for sensitive data
- Regular security audits of dependencies
- GDPR compliance for EU users

### Access Control
- Admin panel protected with strong authentication
- Database access restricted to application servers
- Regular credential rotation
- Audit logging for administrative actions

## 🧪 Testing in Production

### Synthetic Monitoring
```bash
# Add to crontab for continuous monitoring
*/15 * * * * /usr/local/bin/node /app/synthetic-tests.js
```

### A/B Testing for Improvements
- Test different system prompts for voice responses
- Compare retrieval algorithms
- Measure impact of knowledge base updates

## 📈 Performance Optimization

### Caching Strategy
- Redis caching for frequent knowledge base queries
- CDN caching for static frontend assets
- Database query result caching

### Auto-scaling Configuration
```yaml
# Kubernetes auto-scaling example
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: voice-service-hpa
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: voice-service
  minReplicas: 2
  maxReplicas: 10
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 70
```

## 🚨 Incident Response

### Common Issues and Solutions

1. **High latency responses:**
   - Check database query performance
   - Monitor OpenRouter API status
   - Verify network connectivity

2. **Voice quality issues:**
   - Check Deepgram API status and quota
   - Verify audio codec compatibility
   - Monitor WebSocket connection stability

3. **Knowledge base accuracy problems:**
   - Review recent conversation logs
   - Analyze similarity scores for failing queries
   - Update knowledge base content as needed

### Rollback Procedure
1. Revert to previous Docker images
2. Restore database if schema changes were made
3. Update DNS to point to backup infrastructure if needed
4. Communicate status to stakeholders

## 📞 Support and Maintenance

### Regular Maintenance Tasks
- [ ] Weekly knowledge base review and updates
- [ ] Monthly security patch updates
- [ ] Quarterly performance review and optimization
- [ ] Bi-annual disaster recovery testing

### Contact Information
- **Technical Issues:** [your-tech-support-email]
- **Business Inquiries:** aroonavikram@gmail.com
- **Emergency Contacts:** [emergency-contact-info]

---

## 🎉 Go-Live Checklist

Before announcing the production system:

- [ ] All production tests passing
- [ ] Monitoring and alerting configured
- [ ] SSL certificates installed and verified
- [ ] Domain DNS properly configured
- [ ] Load testing completed successfully
- [ ] Security audit completed
- [ ] Backup and disaster recovery tested
- [ ] Team trained on monitoring and incident response
- [ ] Documentation updated and accessible
- [ ] Stakeholder communication plan ready

**Production URL:** https://virtual-aroona.your-domain.com

**Admin Panel:** https://virtual-aroona.your-domain.com/admin

**API Documentation:** https://virtual-aroona.your-domain.com/api/docs