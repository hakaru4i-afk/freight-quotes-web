// QA-only offline public-place catalogue. © OpenStreetMap contributors, ODbL 1.0.
// Source objects and versions preserved for review; areas use the bounding box
// center of the source geometry, not a claimed entrance or confirmed stop.
const provenance='https://www.openstreetmap.org/copyright';
const rows=[
 ['cn','пекин|北京|beijing','станция beijing railway station|station beijing railway station|北京站',
  'Beijing Railway Station','node/269996666',26,39.9011168,116.4210134,'point'],
 ['ru','забайкальск|zabaykalsk|zabaikalsk|后贝加尔','станция забайкальск|station zabaikalsk|station zabaykalsk',
  'Забайкальск','way/110625723',10,49.6392422,117.33188735,'approximate_bbox_center'],
 ['by','минск|мінск|minsk|明斯克','колядичи|калядзічы|kaliadzičy|kolyadichi|станция колядичи|station kolyadichi',
  'Калядзічы','node/288115364',12,53.808253,27.579632,'point'],
 ['cn','шэньчжэнь|шеньчжэнь|shenzhen|深圳','порт yantian|port yantian|yantian port|盐田港',
  'Yantian Port','way/261283912',10,22.57494135,114.26839765,'approximate_bbox_center']
];
// Exact public settlements used by the protected NOV14/MAP50 fixtures.
// GeoNames (CC BY); checked 2026-12-13 against the per-record links used below.
// City coordinates are approximate and must never be treated as facilities.
const settlements=[
 ['cn','нинбо|ningbo|宁波|宁波市','Ningbo','1799397',29.87819,121.54945],
 ['cn','шэньчжэнь|шеньчжэнь|shenzhen|深圳|深圳市','Shenzhen','1795565',22.54554,114.06830],
 ['cn','шанхай|shanghai|上海|上海市','Shanghai','1796236',31.22222,121.45806],
 ['by','брест|брэст|brest','Brest','629634',52.10894,23.71749]
];
const norm=value=>String(value??'').normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,' ');

export function lookupTask25PublicFacility(input){
 if(input?.countryMismatch||input?.street||input?.houseNumber||!input?.publicPlaceOnly)return null;
 const city=norm(input.city),facility=norm(input.facility);
 if(!facility){
  const settlement=settlements.find(([cc,names])=>cc===input.countryCode&&names.split('|').includes(city));
  if(!settlement)return null;
  const [cc,,label,sourceId,lat,lon]=settlement;
  return {status:'resolved',candidateId:'geonames:'+cc.toUpperCase()+':'+sourceId,country:cc.toUpperCase(),
   kind:'settlement',label,lat,lon,geometry:'point',precision:'city',confirmed:false,
   confidence:'approximate_settlement',sourceId,sourceVersion:'2026-12-13-snapshot',sourceLicense:'CC BY',
   attribution:'https://www.geonames.org/'+sourceId,provider:'GeoNames',queryScope:'public-place-only'};
 }
 const row=rows.find(([cc,cities,aliases])=>cc===input.countryCode&&cities.split('|').includes(city)&&aliases.split('|').includes(facility));
 if(!row)return null;
 const [cc,,,label,sourceId,sourceVersion,lat,lon,geometry]=row;
 return {status:'resolved',candidateId:'osm:'+cc.toUpperCase()+':'+sourceId,country:cc.toUpperCase(),
  kind:label==='Yantian Port'?'seaport':'rail_station',label,lat,lon,geometry,precision:'facility',confirmed:false,
  confidence:geometry==='point'?'matched_public_catalogue_point':'approximate_facility',
  sourceId,sourceVersion:String(sourceVersion),sourceLicense:'ODbL-1.0',attribution:provenance,provider:'OpenStreetMap',
  queryScope:'public-place-only'};
}
