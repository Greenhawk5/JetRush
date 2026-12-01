// Pure Node.js PostgreSQL 3.0 Wire Protocol & TLS Handshake Probe
// Zero external dependencies — Uses built-in node:net and node:tls

import net from 'node:net';
import tls from 'node:tls';

const HOST = process.env.PGHOST;
const PORT = parseInt(process.env.PGPORT || '5432', 10);

if (!HOST) {
    console.error('[ERROR] PGHOST environment variable is required.');
    process.exit(1);
}

console.log(`[PROBE] Probing PostgreSQL server at ${HOST}:${PORT}...`);

async function probe() {
    return new Promise((resolve, reject) => {
        const socket = net.createConnection({ host: HOST, port: PORT }, () => {
            console.log('[PROBE] TCP Connection established successfully.');
            
            // 1. Send SSLRequest packet
            // Length: 8 bytes (int32), Code: 80877103 (0x04D2162F in big-endian)
            const sslReq = Buffer.alloc(8);
            sslReq.writeInt32BE(8, 0);
            sslReq.writeInt32BE(80877103, 4);
            
            console.log('[PROBE] Sending PostgreSQL SSLRequest (80877103)...');
            socket.write(sslReq);
        });

        socket.once('data', (data) => {
            const responseChar = data.toString('latin1', 0, 1);
            console.log(`[PROBE] Server SSL response code: '${responseChar}'`);
            
            if (responseChar === 'S') {
                console.log('[PROBE] Server supports and requests SSL/TLS! Initiating TLS Handshake...');
                
                // Upgrade socket to TLS
                const tlsSocket = tls.connect({
                    socket: socket,
                    host: HOST,
                    servername: HOST,
                    rejectUnauthorized: false // We will inspect the certificate manually to audit CA validity
                }, () => {
                    console.log('[PROBE] TLS Handshake SUCCESSFUL!');
                    const cipher = tlsSocket.getCipher();
                    const protocol = tlsSocket.getProtocol();
                    const cert = tlsSocket.getPeerCertificate();
                    const authorized = tlsSocket.authorized;
                    const authError = tlsSocket.authorizationError;
                    
                    console.log(`[PROBE] TLS Protocol: ${protocol}`);
                    console.log(`[PROBE] TLS Cipher: ${cipher.name} (${cipher.version})`);
                    console.log(`[PROBE] TLS Authorized by CA: ${authorized} ${authError ? '(' + authError + ')' : ''}`);
                    console.log(`[PROBE] Cert Subject:`, cert.subject);
                    console.log(`[PROBE] Cert Issuer:`, cert.issuer);
                    console.log(`[PROBE] Cert Valid From: ${cert.valid_from} to ${cert.valid_to}`);
                    
                    // Now send StartupMessage over TLS
                    // Format: length (int32), version 3.0 (0x00030000), "user\0base-user\0database\0default\0\0"
                    const params = Buffer.from('user\0base-user\0database\0default\0\0', 'latin1');
                    const startup = Buffer.alloc(8 + params.length);
                    startup.writeInt32BE(startup.length, 0);
                    startup.writeInt32BE(0x00030000, 4); // Protocol version 3.0
                    params.copy(startup, 8);
                    
                    console.log('[PROBE] Sending StartupMessage (version 3.0, user: base-user, database: default)...');
                    tlsSocket.write(startup);
                });
                
                tlsSocket.on('data', (chunk) => {
                    const messageType = String.fromCharCode(chunk[0]);
                    const messageLen = chunk.readInt32BE(1);
                    console.log(`[PROBE] Received Backend Message Type: '${messageType}' (Length: ${messageLen})`);
                    
                    if (messageType === 'R') { // Authentication request
                        const authType = chunk.readInt32BE(5);
                        let authName = 'Unknown (' + authType + ')';
                        if (authType === 0) authName = 'AuthenticationOk (no password required)';
                        if (authType === 3) authName = 'AuthenticationCleartextPassword';
                        if (authType === 5) authName = 'AuthenticationMD5Password';
                        if (authType === 10) authName = 'AuthenticationSASL (SCRAM-SHA-256)';
                        console.log(`[PROBE] Authentication Required: ${authName}`);
                        
                        tlsSocket.destroy();
                        resolve({ ssl: true, authType, authName });
                    } else if (messageType === 'E') { // ErrorResponse
                        const errorMsg = chunk.toString('utf8', 5);
                        console.log(`[PROBE] Received ErrorResponse from PostgreSQL:`, errorMsg.replace(/\0/g, ' '));
                        tlsSocket.destroy();
                        resolve({ ssl: true, error: errorMsg });
                    }
                });
                
                tlsSocket.on('error', (err) => {
                    console.error('[PROBE] TLS Socket error:', err.message);
                    reject(err);
                });
            } else if (responseChar === 'N') {
                console.log('[PROBE] Server responded "N" (SSL not enabled on this instance). Continuing over standard TCP...');
                
                // Send StartupMessage directly over standard TCP socket
                // Format: length (int32), version 3.0 (0x00030000), "user\0base-user\0database\0default\0\0"
                const params = Buffer.from('user\0base-user\0database\0default\0\0', 'latin1');
                const startup = Buffer.alloc(8 + params.length);
                startup.writeInt32BE(startup.length, 0);
                startup.writeInt32BE(0x00030000, 4); // Protocol version 3.0
                params.copy(startup, 8);
                
                console.log('[PROBE] Sending StartupMessage (version 3.0, user: base-user, database: default)...');
                socket.write(startup);
                
                socket.on('data', (chunk) => {
                    const messageType = String.fromCharCode(chunk[0]);
                    const messageLen = chunk.readInt32BE(1);
                    console.log(`[PROBE] Received Backend Message Type: '${messageType}' (Length: ${messageLen})`);
                    
                    if (messageType === 'R') { // Authentication request
                        const authType = chunk.readInt32BE(5);
                        let authName = 'Unknown (' + authType + ')';
                        if (authType === 0) authName = 'AuthenticationOk (no password required)';
                        if (authType === 3) authName = 'AuthenticationCleartextPassword';
                        if (authType === 5) authName = 'AuthenticationMD5Password';
                        if (authType === 10) authName = 'AuthenticationSASL (SCRAM-SHA-256)';
                        console.log(`[PROBE] Authentication Required: ${authName}`);
                        
                        socket.destroy();
                        resolve({ ssl: false, authType, authName });
                    } else if (messageType === 'E') { // ErrorResponse
                        const errorMsg = chunk.toString('utf8', 5);
                        console.log(`[PROBE] Received ErrorResponse from PostgreSQL:`, errorMsg.replace(/\0/g, ' '));
                        socket.destroy();
                        resolve({ ssl: false, error: errorMsg });
                    }
                });
            } else {
                console.log(`[PROBE] Unexpected response byte: 0x${data[0].toString(16)}`);
                socket.destroy();
                resolve({ rawResponse: data });
            }
        });

        socket.on('error', (err) => {
            console.error('[PROBE] TCP Socket error:', err.message);
            reject(err);
        });
        
        socket.setTimeout(8000, () => {
            console.error('[PROBE] Connection timed out after 8s');
            socket.destroy();
            reject(new Error('Connection timed out'));
        });
    });
}

probe().then(res => {
    console.log('[PROBE FINISHED] Results:', res);
}).catch(err => {
    console.error('[PROBE FAILED]', err);
});
