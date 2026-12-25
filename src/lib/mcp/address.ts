import { BlockList, isIP } from "node:net";

/*
 * Which IP addresses the server may connect to on a user's behalf: public
 * unicast ones, nothing else. A deny-list of every special range (IANA's
 * registries), because an address a user typed must never reach our own
 * network, this machine or a cloud's metadata service. IPv6 is allowed only
 * inside 2000::/3, so a range nobody listed is refused, and the ranges that
 * carry an IPv4 address inside are refused whole.
 */

const blocked = new BlockList();

const IPV4: readonly [string, number][] = [
  ["0.0.0.0", 8], // this network
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier NAT; some clouds' metadata
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local; metadata
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.31.196.0", 24], // AS112
  ["192.52.193.0", 24], // AMT
  ["192.88.99.0", 24], // 6to4 relays
  ["192.168.0.0", 16], // private
  ["192.175.48.0", 24], // AS112
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, broadcast
];
for (const [network, prefix] of IPV4) {
  blocked.addSubnet(network, prefix, "ipv4");
}

const IPV6: readonly [string, number][] = [
  ["2001::", 23], // protocol assignments, Teredo
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4: an IPv4 address inside
  ["2620:4f:8000::", 48], // AS112
  ["3fff::", 20], // documentation
];
for (const [network, prefix] of IPV6) {
  blocked.addSubnet(network, prefix, "ipv6");
}

const globalUnicast = new BlockList();
globalUnicast.addSubnet("2000::", 3, "ipv6");

/** Whether `address` (an IP literal, no brackets) is public unicast. */
export function isPublicAddress(address: string): boolean {
  switch (isIP(address)) {
    case 4:
      return !blocked.check(address, "ipv4");
    case 6:
      // `%zone` marks a link-local address.
      return (
        !address.includes("%") &&
        globalUnicast.check(address, "ipv6") &&
        !blocked.check(address, "ipv6")
      );
    default:
      return false;
  }
}
