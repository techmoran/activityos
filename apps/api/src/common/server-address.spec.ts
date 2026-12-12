import { serverAddress } from './server-address';
it('preserves the local listener and accepts hosted PORT with explicit host', () => {
  expect(serverAddress({})).toEqual({host:'127.0.0.1',port:4000});
  expect(serverAddress({API_PORT:'4010'}).port).toBe(4010);
  expect(serverAddress({API_HOST:'0.0.0.0',PORT:'10000',API_PORT:'4000'})).toEqual({host:'0.0.0.0',port:10000});
});
it.each(['0','65536','abc','-1','1.5'])('rejects invalid port %s', PORT => {
  expect(() => serverAddress({PORT})).toThrow('valid API port');
});
