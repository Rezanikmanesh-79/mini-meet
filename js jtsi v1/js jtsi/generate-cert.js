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

const pemKey = pki.privateKeyToPem(keys.privateKey);
const pemCert = pki.certificateToPem(cert);

fs.writeFileSync('server.key', pemKey);
fs.writeFileSync('server.cert', pemCert);

console.log('Certificate created successfully!');
