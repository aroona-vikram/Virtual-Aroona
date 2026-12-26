#!/bin/bash

# Test Production Authentication for Virtual Aroona
# This script tests the cross-origin session cookie authentication

BACKEND_URL="${BACKEND_URL:-http://localhost:3000}"
FRONTEND_ORIGIN="${FRONTEND_ORIGIN:-http://localhost:3001}"
ADMIN_PASSWORD="${ADMIN_PASSWORD:-your_admin_password_here}"

echo "================================================"
echo "Virtual Aroona - Production Auth Test"
echo "================================================"
echo ""
echo "Backend: $BACKEND_URL"
echo "Frontend Origin: $FRONTEND_ORIGIN"
echo ""

# Step 1: Login
echo "Step 1: Testing login endpoint..."
LOGIN_RESPONSE=$(curl -s -i -X POST "$BACKEND_URL/admin/login" \
  -H "Content-Type: application/json" \
  -H "Origin: $FRONTEND_ORIGIN" \
  -H "Referer: $FRONTEND_ORIGIN/" \
  -d "{\"password\":\"$ADMIN_PASSWORD\"}" \
  -c cookies.txt)

echo "$LOGIN_RESPONSE" | head -20
echo ""

# Check for Set-Cookie header
if echo "$LOGIN_RESPONSE" | grep -q "Set-Cookie.*aroona.sid"; then
  echo "✓ Session cookie set"
else
  echo "✗ No session cookie found"
  exit 1
fi

# Check for Secure flag
if echo "$LOGIN_RESPONSE" | grep -q "Secure"; then
  echo "✓ Secure flag present"
else
  echo "✗ Secure flag missing"
fi

# Check for SameSite=None
if echo "$LOGIN_RESPONSE" | grep -q "SameSite=None" || echo "$LOGIN_RESPONSE" | grep -q "SameSite=none"; then
  echo "✓ SameSite=None present"
else
  echo "✗ SameSite=None missing"
fi

# Check for HttpOnly
if echo "$LOGIN_RESPONSE" | grep -q "HttpOnly"; then
  echo "✓ HttpOnly flag present"
else
  echo "✗ HttpOnly flag missing"
fi

echo ""

# Step 2: Test authenticated endpoint
echo "Step 2: Testing authenticated endpoint (/admin/knowledge)..."
KNOWLEDGE_RESPONSE=$(curl -s -i -X GET "$BACKEND_URL/admin/knowledge" \
  -H "Origin: $FRONTEND_ORIGIN" \
  -H "Referer: $FRONTEND_ORIGIN/admin/knowledge" \
  -b cookies.txt)

echo "$KNOWLEDGE_RESPONSE" | head -20
echo ""

# Check response status
if echo "$KNOWLEDGE_RESPONSE" | grep -q "HTTP/.*200"; then
  echo "✓ Knowledge endpoint returned 200 OK"
  echo ""
  echo "✓✓✓ Authentication working correctly! ✓✓✓"
elif echo "$KNOWLEDGE_RESPONSE" | grep -q "HTTP/.*401"; then
  echo "✗ Knowledge endpoint returned 401 Unauthorized"
  echo ""
  echo "Authentication still failing. Check:"
  echo "1. CORS_ORIGINS includes: $FRONTEND_ORIGIN"
  echo "2. SESSION_SECRET is set in production"
  echo "3. Both URLs are HTTPS"
  exit 1
else
  echo "✗ Unexpected response"
  exit 1
fi

# Cleanup
rm -f cookies.txt
