import forge from 'node-forge';
import fs from 'fs';

const pki = forge.pki;
const keys = pki.rsa.generateKeyPair(2048);
const cert = pki.createCertificate();

cert.publicKey = keys.publicKey;
cert.serialNumber = '01';
cert.validity.notBefore = new Date();
cert.validity.notAfter = new Date();
cert.validity.notAfter.setFullYear(cert.validity.notBefore.getFullYear() + 1);

const attrs = [{
    name: 'commonName',
    value: 'localhost'
}];

cert.setSubject(attrs);
cert.setIssuer(attrs);
cert.sign(keys.privateKey);

fs.writeFileSync('server.key', pki.privateKeyToPem(keys.privateKey));
fs.writeFileSync('server.cert', pki.certificateToPem(cert));

console.log('SSL certificates created');
