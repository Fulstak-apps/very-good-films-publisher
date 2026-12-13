import {approvedSource} from './source-policy.mjs';
import {verifiedSourceIdentity,releasableMetadataHold} from './source-metadata.mjs';
import {validate} from './editorial.mjs';
export function releaseVerifiedSource(item,entry){
 if(!item||item.kind!=='source_repost'||item.status!=='needs_review'||!releasableMetadataHold(item.review_reason)||item.instagram_media_id||item.threads_media_id||item.facebook_media_id)return false;
 if(item.key!==entry.key||item.asset_sha256!==entry.asset_sha256||item.source_post_url!==entry.source_post_url||!approvedSource(item.source_post_url))return false;
 if(!item.source_caption?.normalize('NFKC').toLowerCase().includes(`${entry.title} (${entry.year})`.toLowerCase()))return false;
 const {title,year,type,director,cast,synopsis,metadata_source}=entry;
 if(!metadata_source?.startsWith('https://'))return false;
 const details={title,year,type,director,cast,synopsis,metadata_source,identity_verified:true,identity:{version:'source-catalog-identity-v2',method:'editor_verified_primary_source',source_title:title,source_year:year,catalog_title:title,catalog_year:year,catalog_type:type,evidence:['caption_literal_title','catalog_exact_title','source_year_match']}};
 const candidate={...item,source_details:details};
 if(!verifiedSourceIdentity(details,item.source_caption)||validate(candidate,true).length)return false;
 item.source_details=details;item.status='ready';item.caption_style='source_repost';item.updated_at=new Date().toISOString();
 delete item.review_reason;delete item.metadata_pending;delete item.metadata_retry_at;
 return true;
}
