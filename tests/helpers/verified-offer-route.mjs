export function verifiedOfferRoutes(offers) {
  return Object.fromEntries(offers.filter(offer => offer.waypoints).map(offer => [
    offer.id,
    {borderEvidence: {
      version: 1,
      confirmed: true,
      bidId: offer.id,
      roundId: offer.round_id,
      orderCode: offer.order_code,
      route: offer.route,
      waypoints: offer.waypoints,
    }},
  ]));
}
