// A recorded external name grants no system identity or customer access.
export function inquiryOwnerName(inquiry,people=[],fallback='待分配'){
 return inquiry?.external_owner_name || people.find(p=>p.id===inquiry?.owner_id)?.full_name || fallback;
}
