-- #94 / QA-008: candidate for isolated PostgreSQL rehearsal.
-- Run in a single transaction on the reviewed schema. NOT a production deployment command.
-- Keep the existing immutable selection trigger and all existing historical rows.
ALTER TABLE freight.offer_selections ADD COLUMN linked_tender_id text REFERENCES freight.tenders(id);
DROP INDEX freight.shipment_single_winner_per_round;
CREATE UNIQUE INDEX shipment_single_winner_per_round ON freight.offer_selections(round_id) WHERE linked_tender_id IS NULL;
CREATE UNIQUE INDEX shipment_single_linked_award_per_round ON freight.offer_selections(round_id) WHERE linked_tender_id IS NOT NULL;
CREATE UNIQUE INDEX shipment_single_award_per_linked_tender ON freight.offer_selections(linked_tender_id) WHERE linked_tender_id IS NOT NULL;

CREATE OR REPLACE FUNCTION freight.guard_offer_selection_against_late_drafts()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'freight','pg_catalog'
AS $function$
DECLARE v_current text; v_created text; v_tender text; v_offer text; v_participant text; v_amount double precision; v_currency text;
BEGIN
  SELECT r.round_id INTO v_current FROM freight.requests r
  WHERE r.order_code=NEW.order_code AND r.round_id=NEW.round_id FOR UPDATE;
  IF v_current IS NULL THEN RAISE EXCEPTION 'Winner can be chosen only in the current request round'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM freight.notifications n JOIN freight.bids b ON b.id=NEW.bid_id
    WHERE n.id=NEW.notification_id AND n.order_code=NEW.order_code AND n.round_id=NEW.round_id
    AND b.order_code=NEW.order_code AND b.round_id=NEW.round_id AND lower(b.submitted_email)=lower(n.recipient)
  ) THEN RAISE EXCEPTION 'Selected bid must belong to its carrier and current round'; END IF;
  IF EXISTS (SELECT 1 FROM freight.shipment_late_bid_drafts d WHERE d.round_id=NEW.round_id AND d.status='active')
  THEN RAISE EXCEPTION 'Cannot choose winner while late bid is being prepared'; END IF;

  IF NEW.linked_tender_id IS NULL THEN
    IF EXISTS (SELECT 1 FROM freight.offer_selections s WHERE s.order_code=NEW.order_code AND s.round_id=NEW.round_id)
    THEN RAISE EXCEPTION 'Winner already selected for this round'; END IF;
    IF EXISTS (SELECT 1 FROM freight.tenders t JOIN freight.tender_events e ON e.tender_id=t.id AND e.type='created'
      WHERE t.order_code=NEW.order_code AND t.status IN ('active','closed') AND e.detail::jsonb->>'source_round_id'=NEW.round_id)
    THEN RAISE EXCEPTION 'AUCTION_IN_PROGRESS'; END IF;
    RETURN NEW;
  END IF;

  -- Only a finalized linked protocol can create a second immutable selection.
  IF EXISTS(SELECT 1 FROM freight.offer_selections s WHERE s.round_id=NEW.round_id AND s.linked_tender_id IS NOT NULL)
  THEN RAISE EXCEPTION 'AUCTION_AWARD_ALREADY_RECORDED'; END IF;
  IF EXISTS(SELECT 1 FROM freight.request_lifecycle l WHERE l.source_kind='request' AND l.source_id=NEW.round_id AND (l.hidden=1 OR l.state='annulled'))
  THEN RAISE EXCEPTION 'AUCTION_SOURCE_STALE'; END IF;
  IF EXISTS(SELECT 1 FROM freight.shipment_bookings k WHERE k.source_kind='request' AND k.source_id=NEW.round_id AND (NULLIF(k.taken_at,'') IS NOT NULL OR k.state<>'draft'))
    OR EXISTS(SELECT 1 FROM freight.shipment_tracking k WHERE k.source_kind='request' AND k.source_id=NEW.round_id AND (NULLIF(k.started_at,'') IS NOT NULL OR k.cargo_status<>'awaiting_loading'))
    OR EXISTS(SELECT 1 FROM freight.shipment_execution k WHERE k.source_kind='request' AND k.source_id=NEW.round_id)
    OR EXISTS(SELECT 1 FROM freight.shipment_completions k WHERE k.source_kind='request' AND k.source_id=NEW.round_id)
    OR EXISTS(SELECT 1 FROM freight.transport_documents k WHERE k.source_kind='request' AND k.source_id=NEW.round_id)
    OR EXISTS(SELECT 1 FROM freight.shipment_task2_state k WHERE k.order_code=NEW.order_code AND k.status<>'awaiting_take')
  THEN RAISE EXCEPTION 'AUCTION_EXECUTION_STARTED'; END IF;

  SELECT t.id,t.winner,t.currency,fin.detail::jsonb->>'offer_id'
  INTO v_tender,v_participant,v_currency,v_offer
  FROM freight.tenders t
  JOIN freight.tender_events opened ON opened.tender_id=t.id AND opened.type='created'
  JOIN freight.tender_events fin ON fin.tender_id=t.id AND fin.type='finalized'
  WHERE t.id=NEW.linked_tender_id AND t.order_code=NEW.order_code AND t.status='finalized' AND t.mode='price'
    AND opened.detail::jsonb->>'source_round_id'=NEW.round_id AND fin.detail::jsonb->>'winner'=t.winner;
  IF v_tender IS NULL THEN RAISE EXCEPTION 'AUCTION_PROTOCOL_NOT_FINAL'; END IF;

  SELECT o.amount INTO v_amount FROM freight.tender_offers o
  JOIN freight.tender_participants p ON p.id=o.participant_id AND p.tender_id=o.tender_id
  JOIN freight.notifications n ON n.id=NEW.notification_id AND lower(n.recipient)=lower(p.login)
  JOIN freight.bids b ON b.id=NEW.bid_id AND b.decision='accepted' AND b.currency=v_currency
  JOIN freight.tender_events i ON i.tender_id=o.tender_id AND i.type='initial'
    AND i.detail::jsonb->>'participant_id'=p.id AND i.detail::jsonb->>'source_bid'=b.id
  JOIN freight.tender_offers initial ON initial.id=i.detail::jsonb->>'offer_id' AND initial.tender_id=o.tender_id AND initial.participant_id=p.id
    AND initial.kind='initial' AND initial.amount=b.amount
  JOIN freight.accounts a ON a.login=p.login AND a.enabled=1
  JOIN freight.members m ON m.email=p.login AND m.role='carrier'
  LEFT JOIN freight.tender_offer_reviews rv ON rv.offer_id=o.id
  LEFT JOIN freight.carrier_service cs ON cs.login=p.login
  WHERE o.id=v_offer AND o.tender_id=v_tender AND o.participant_id=v_participant
    AND COALESCE(rv.decision,'accepted')='accepted' AND COALESCE(cs.blocked,0)=0 AND COALESCE(cs.score,100)>=76
    AND o.amount<=initial.amount
    AND NOT EXISTS(SELECT 1 FROM freight.declines d WHERE d.round_id=NEW.round_id AND lower(d.recipient)=lower(p.login))
    AND NOT EXISTS(SELECT 1 FROM freight.order_exclusions x WHERE x.order_code=NEW.order_code AND lower(x.carrier_login)=lower(p.login))
    AND NOT EXISTS(SELECT 1 FROM freight.fulfillment_failures f WHERE f.order_code=NEW.order_code AND lower(f.carrier_login)=lower(p.login));
  IF v_amount IS NULL THEN RAISE EXCEPTION 'AUCTION_AWARD_EVIDENCE_INVALID'; END IF;

  -- A lower accepted eligible offer, or equal offer from another eligible participant,
  -- prevents selecting a different winner. Pending reviews cannot be bypassed.
  IF EXISTS(SELECT 1 FROM freight.tender_offers o
    JOIN freight.tender_offer_reviews rv ON rv.offer_id=o.id WHERE o.tender_id=v_tender AND rv.decision='pending')
  OR EXISTS(SELECT 1 FROM freight.tender_offers o JOIN freight.tender_participants p ON p.id=o.participant_id
    JOIN freight.accounts a ON a.login=p.login AND a.enabled=1
    JOIN freight.members m ON m.email=p.login AND m.role='carrier'
    LEFT JOIN freight.tender_offer_reviews rv ON rv.offer_id=o.id LEFT JOIN freight.carrier_service cs ON cs.login=p.login
    WHERE o.tender_id=v_tender AND COALESCE(rv.decision,'accepted')='accepted'
      AND COALESCE(cs.blocked,0)=0 AND COALESCE(cs.score,100)>=76
      AND NOT EXISTS(SELECT 1 FROM freight.declines d WHERE d.round_id=NEW.round_id AND lower(d.recipient)=lower(p.login))
      AND NOT EXISTS(SELECT 1 FROM freight.order_exclusions x WHERE x.order_code=NEW.order_code AND lower(x.carrier_login)=lower(p.login))
      AND NOT EXISTS(SELECT 1 FROM freight.fulfillment_failures f WHERE f.order_code=NEW.order_code AND lower(f.carrier_login)=lower(p.login))
      AND (o.amount<v_amount OR (o.amount=v_amount AND o.participant_id<>v_participant)))
  THEN RAISE EXCEPTION 'AUCTION_WINNER_NOT_UNIQUE_MINIMUM'; END IF;

  IF (NEW.snapshot::jsonb #>> '{selection,bid,amount}')::double precision IS DISTINCT FROM v_amount
     OR NEW.snapshot::jsonb #>> '{selection,bid,currency}' IS DISTINCT FROM v_currency
     OR NEW.snapshot::jsonb #>> '{selection,bidId}' IS DISTINCT FROM NEW.bid_id
     OR NEW.snapshot::jsonb #>> '{selection,notificationId}' IS DISTINCT FROM NEW.notification_id
     OR NEW.snapshot::jsonb #>> '{selection,tenderId}' IS DISTINCT FROM NEW.linked_tender_id
  THEN RAISE EXCEPTION 'AUCTION_AWARD_SNAPSHOT_MISMATCH'; END IF;
  SELECT MAX(created) INTO v_created FROM freight.offer_selections WHERE round_id=NEW.round_id;
  IF v_created IS NOT NULL AND NEW.created<=v_created THEN RAISE EXCEPTION 'AUCTION_AWARD_NOT_NEWER'; END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION freight.guard_offer_selection_against_late_drafts() FROM PUBLIC,anon,authenticated;

-- Source price and scope cannot change during the auction. Existing audit/history
-- rows remain immutable; these guards reserve only active/closed linked rounds.
CREATE FUNCTION freight.guard_linked_auction_source_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'freight','pg_catalog' AS $function$
DECLARE v_order text; v_round text;
BEGIN
  IF TG_OP='INSERT' THEN v_order:=NEW.order_code;v_round:=NEW.round_id;
  ELSE v_order:=OLD.order_code;v_round:=OLD.round_id; END IF;
  IF TG_TABLE_NAME<>'requests' THEN PERFORM 1 FROM freight.requests WHERE order_code=v_order FOR UPDATE; END IF;
  IF EXISTS(SELECT 1 FROM freight.tenders t JOIN freight.tender_events e ON e.tender_id=t.id AND e.type='created'
    WHERE t.order_code=v_order AND t.status IN ('active','closed') AND e.detail::jsonb->>'source_round_id'=v_round)
  THEN RAISE EXCEPTION 'AUCTION_IN_PROGRESS'; END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION freight.guard_linked_auction_source_mutation() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER linked_auction_bid_guard BEFORE INSERT OR UPDATE OR DELETE ON freight.bids
FOR EACH ROW EXECUTE FUNCTION freight.guard_linked_auction_source_mutation();
CREATE TRIGGER linked_auction_request_guard BEFORE UPDATE OR DELETE ON freight.requests
FOR EACH ROW EXECUTE FUNCTION freight.guard_linked_auction_source_mutation();
CREATE TRIGGER linked_auction_decline_guard BEFORE INSERT OR UPDATE OR DELETE ON freight.declines
FOR EACH ROW EXECUTE FUNCTION freight.guard_linked_auction_source_mutation();
